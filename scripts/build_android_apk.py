"""Build and sign a branded APK. Signing identity stays under .local."""
import argparse
import hashlib
import os
from pathlib import Path
import platform
import re
import secrets
import shutil
import subprocess
from tempfile import TemporaryDirectory
import time
from urllib.request import urlopen
import xml.etree.ElementTree as ET
from zipfile import ZipFile

from prepare_android_apk import ROOT, options, prepare, run

WINDOWS = os.name == 'nt'
SDK_PACKAGES = ('platforms;android-34', 'build-tools;34.0.0')


def jdk_root(option):
    value = option or os.environ.get('JAVA_HOME')
    java = Path(value) / 'bin/java' if value else shutil.which('java')
    if not java:
        raise ValueError('请安装 JDK 17，或通过 --java-home 指定其目录。')
    if WINDOWS and not Path(java).suffix:
        java = Path(java).with_suffix('.exe')
    output = subprocess.check_output([str(java), '-version'], stderr=subprocess.STDOUT, text=True)
    if not re.search(r'version "17(?:[."]|$)', output):
        raise ValueError('Capacitor 6 安卓构建使用 JDK 17，请设置 --java-home。')
    return Path(java).resolve().parent.parent


def sdkmanager(sdk):
    name = 'sdkmanager.bat' if WINDOWS else 'sdkmanager'
    managers = [path for path in (sdk / 'cmdline-tools').glob('*/bin/' + name)]
    return next(iter(managers), None)


def install_tools(sdk):
    repository = 'https://dl.google.com/android/repository/'
    with urlopen(repository + 'repository2-3.xml', timeout=40) as response:
        metadata = ET.fromstring(response.read())
    host = {'Windows': 'windows', 'Linux': 'linux', 'Darwin': 'macosx'}[platform.system()]
    for package in metadata.findall('remotePackage'):
        if package.get('path') != 'cmdline-tools;13.0':
            continue
        for archive in package.findall('archives/archive'):
            if archive.findtext('host-os') != host:
                continue
            complete = archive.find('complete')
            checksum = complete.find('checksum')
            destination = sdk / 'cmdline-tools/13.0'
            destination.parent.mkdir(parents=True, exist_ok=True)
            with TemporaryDirectory(dir=destination.parent) as stage:
                bundle = Path(stage) / 'bundle.zip'
                digest = hashlib.new(checksum.get('type', 'sha1'))
                with urlopen(repository + complete.findtext('url'), timeout=90) as source, bundle.open('wb') as file:
                    while chunk := source.read(1024 * 1024):
                        digest.update(chunk)
                        file.write(chunk)
                if digest.hexdigest() != checksum.text.strip():
                    raise ValueError('Android SDK 下载校验失败。')
                with ZipFile(bundle) as zipped:
                    for item in zipped.infolist():
                        target = (Path(stage) / item.filename).resolve()
                        if not target.is_relative_to(Path(stage).resolve()):
                            raise ValueError('Android SDK 压缩包路径无效。')
                        zipped.extract(item, stage)
                        if not WINDOWS and not item.is_dir() and '/bin/' in item.filename:
                            target.chmod(0o755)
                (Path(stage) / 'cmdline-tools').rename(destination)
            return
    raise ValueError('Android 官方软件源未找到此平台的命令行工具。')


def sdk_root(args, env):
    configured = args.sdk or os.environ.get('ANDROID_SDK_ROOT') or os.environ.get('ANDROID_HOME')
    sdk = Path(configured or ROOT / '.local/android-sdk').resolve()
    if all((sdk / item).is_dir() for item in ('platforms/android-35', 'build-tools/35.0.0')) and not all(
            (sdk / name.replace(';', '/')).is_dir() for name in SDK_PACKAGES):
        env.update(ANDROID_HOME=str(sdk), ANDROID_SDK_ROOT=str(sdk))
        return sdk, '35', '35.0.0'
    absent = [name for name in SDK_PACKAGES if not (sdk / name.replace(';', '/')).is_dir()]
    if absent and not args.install_sdk:
        raise ValueError('缺少 Android SDK 34 或 Build Tools 34.0.0。使用 --install-sdk 自动配置，或选择 GitHub Actions。')
    env.update(ANDROID_HOME=str(sdk), ANDROID_SDK_ROOT=str(sdk))
    if absent:
        manager = sdkmanager(sdk)
        if not manager:
            install_tools(sdk)
            manager = sdkmanager(sdk)
        if args.accept_sdk_licenses:
            run([manager, '--sdk_root=' + str(sdk), '--licenses'], input='y\n' * 30, text=True, env=env)
        run([manager, '--sdk_root=' + str(sdk), *absent], env=env)
    return sdk, '34', '34.0.0'


def identity(args, java, env):
    keystore = (args.keystore or ROOT / '.local/android-signing.keystore').resolve()
    password_file = keystore.with_suffix('.password')
    password = os.environ.get('ANDROID_KEYSTORE_PASSWORD')
    if not password and password_file.is_file():
        password = password_file.read_text(encoding='utf8').strip()
    if not keystore.exists() and not args.keystore:
        if password_file.exists():
            raise ValueError('签名密钥文件缺失。请从备份恢复原密钥。')
        keystore.parent.mkdir(parents=True, exist_ok=True)
        if not password:
            password = secrets.token_urlsafe(32)
            with os.fdopen(os.open(password_file, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'w') as file:
                file.write(password + '\n')
        env['ANDROID_KEYSTORE_PASSWORD'] = password
        try:
            run([java / 'bin' / ('keytool.exe' if WINDOWS else 'keytool'), '-genkeypair', '-noprompt',
                 '-keystore', keystore, '-storetype', 'PKCS12', '-alias', args.key_alias,
                 '-storepass:env', 'ANDROID_KEYSTORE_PASSWORD', '-keyalg', 'RSA', '-keysize', '3072',
                 '-validity', '10000', '-dname', 'CN=Navigator Android Owner'], env=env)
        except (OSError, subprocess.SubprocessError):
            if not keystore.exists():
                password_file.unlink(missing_ok=True)
            raise
    if not keystore.is_file() or not password:
        raise ValueError('找不到已固定的签名密钥或密码。请恢复原文件以便覆盖安装。')
    env['ANDROID_KEYSTORE_PASSWORD'] = password
    return keystore


def build(args):
    java = jdk_root(args.java_home)
    env = dict(os.environ, JAVA_HOME=str(java))
    if args.signing_only:
        print('安卓签名密钥：' + str(identity(args, java, env)), flush=True)
        return
    sdk, compile_sdk, build_tools = sdk_root(args, env)
    keystore = identity(args, java, env)
    staging = ROOT / '.local'
    staging.mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='apk-build-', dir=staging) as temporary:
        project = prepare(Path(temporary), args.mode, args.app_id, args.server_url, args.pair_file, args.public)
        android = project / 'android'
        gradle_file = android / 'app/build.gradle'
        source = gradle_file.read_text(encoding='utf8')
        if compile_sdk != '34':
            variables = android / 'variables.gradle'
            variables.write_text(variables.read_text(encoding='utf8').replace('compileSdkVersion = 34', 'compileSdkVersion = ' + compile_sdk), encoding='utf8')
            source = source.replace('compileSdk rootProject.ext.compileSdkVersion',
                                    'compileSdk rootProject.ext.compileSdkVersion' + chr(10) +
                                    '    buildToolsVersion "' + build_tools + '"')
            with (android / 'build.gradle').open('a', encoding='utf8') as file:
                file.write(chr(10) + '''subprojects {
    plugins.withId('com.android.library') {
        androidComponents.finalizeDsl { extension -> extension.buildToolsVersion = "35.0.0" }
    }
}
''')
            with (android / 'gradle.properties').open('a', encoding='utf8') as file:
                file.write('\nandroid.suppressUnsupportedCompileSdk=' + compile_sdk + '\n')
        source = re.sub(r'(?m)^(\s*versionCode)\s+\d+', rf'\g<1> {args.version_code}', source, count=1)
        source = re.sub(r'(?m)^(\s*versionName)\s+"[^"]*"', rf'\g<1> "{args.version_code}"', source, count=1)
        gradle_file.write_text(source, encoding='utf8')
        gradle = args.gradle or android / ('gradlew.bat' if WINDOWS else 'gradlew')
        if not WINDOWS and not args.gradle:
            gradle.chmod(0o755)
        command = [gradle, '--no-daemon', 'assembleRelease']
        if args.mirror == 'cn':
            if not args.gradle:
                wrapper = android / 'gradle/wrapper/gradle-wrapper.properties'
                props = wrapper.read_text(encoding='utf8')
                archive = re.search(r'distributions/(gradle-[^/\n]+\.zip)', props).group(1)
                with urlopen('https://services.gradle.org/distributions/' + archive + '.sha256', timeout=20) as response:
                    checksum = response.read(256).decode('ascii').strip()
                if not re.fullmatch(r'[a-fA-F0-9]{64}', checksum):
                    raise ValueError('无法校验 Gradle 镜像。')
                props = props.replace('services.gradle.org/distributions/', 'mirrors.huaweicloud.com/gradle/')
                wrapper.write_text(props + chr(10) + 'distributionSha256Sum=' + checksum + chr(10), encoding='utf8')
            init = project / 'navigator-mirrors.gradle'
            init.write_text("""gradle.beforeProject { project ->
    [project.buildscript.repositories, project.repositories].each { repos ->
        repos.maven { url = project.uri('https://maven.aliyun.com/repository/google') }
        repos.maven { url = project.uri('https://maven.aliyun.com/repository/central') }
    }
}
""", encoding='utf8')
            command.extend(['--init-script', init])
        run(command, cwd=android, env=env)
        release = android / 'app/build/outputs/apk/release/app-release-unsigned.apk'
        signer = sdk / 'build-tools' / build_tools / ('apksigner.bat' if WINDOWS else 'apksigner')
        signed = project / 'signed.apk'
        run([signer, 'sign', '--ks', keystore, '--ks-key-alias', args.key_alias, '--ks-pass',
             'env:ANDROID_KEYSTORE_PASSWORD', '--out', signed, release], env=env)
        run([signer, 'verify', '--verbose', signed], env=env)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(signed, args.output)
    print('已签名 APK：' + str(args.output.resolve()), flush=True)
    if args.serve:
        from serve_apk import serve
        serve(args.output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    options(parser)
    parser.add_argument('--sdk', type=Path)
    parser.add_argument('--java-home', type=Path)
    parser.add_argument('--gradle', type=Path)
    parser.add_argument('--install-sdk', action='store_true')
    parser.add_argument('--accept-sdk-licenses', action='store_true')
    parser.add_argument('--mirror', choices=['official', 'cn'], default='official')
    parser.add_argument('--keystore', type=Path)
    parser.add_argument('--key-alias', default='navigator')
    parser.add_argument('--version-code', type=int, default=int(time.time()))
    parser.add_argument('--output', type=Path, default=ROOT / 'dist-apk/领航手记-定制版.apk')
    parser.add_argument('--serve', action='store_true')
    parser.add_argument('--signing-only', action='store_true', help='只生成或验证固定签名密钥，不需要 Android SDK')
    args = parser.parse_args()
    if not 1 <= args.version_code <= 2_100_000_000:
        parser.error('version-code 必须在 Android 支持的范围内。')
    try:
        build(args)
    except (OSError, ValueError, subprocess.SubprocessError) as error:
        parser.exit(1, str(error) + '\n')
