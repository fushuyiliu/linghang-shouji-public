"""Derive the install icons from the brand image selected in the configuration."""
import argparse
from io import BytesIO
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from brand import ROOT, load_brand, variant_paths


def apply(public):
    try:
        from PIL import Image, ImageOps
    except ImportError as error:
        raise ValueError('需要 Pillow。请使用工作台虚拟环境，或运行 python -m pip install Pillow。') from error
    brand, _, colors = load_brand(private=not public)
    paths = variant_paths(brand['icon'])
    source = ROOT / brand['icon']
    with Image.open(source) as original:
        original = ImageOps.exif_transpose(original).convert('RGBA')
        image = ImageOps.fit(original, (512, 512), Image.Resampling.LANCZOS)
    maskable = Image.new('RGBA', (512, 512), colors['backgroundColor'])
    safe = image.resize((288, 288), Image.Resampling.LANCZOS)
    maskable.alpha_composite(safe, ((512 - safe.width) // 2,) * 2)
    apple = Image.new('RGBA', (180, 180), colors['backgroundColor'])
    apple.alpha_composite(image.resize(apple.size, Image.Resampling.LANCZOS))
    variants = {
        'icon192': (image.resize((192, 192), Image.Resampling.LANCZOS), 'PNG'),
        'icon512': (image, 'PNG'), 'appleIcon': (apple.convert('RGB'), 'PNG'),
        'maskableIcon': (maskable.convert('RGB'), 'PNG'), 'favicon': (image, 'ICO'),
    }
    # Encode everything first and replace each destination atomically.
    encoded = {}
    for key, (output, format_name) in variants.items():
        buffer = BytesIO()
        options = {'sizes': [(16, 16), (32, 32), (48, 48), (128, 128), (256, 256)]} if format_name == 'ICO' else {}
        output.save(buffer, format=format_name, **options)
        encoded[key] = buffer.getvalue()
    for key, content in encoded.items():
        target = ROOT / paths[key]
        with NamedTemporaryFile(dir=target.parent, delete=False) as temporary:
            temporary.write(content)
        try:
            Path(temporary.name).replace(target)
        finally:
            Path(temporary.name).unlink(missing_ok=True)
    print(f'已同步应用图标、PWA、iOS 和工作台标志：{source.relative_to(ROOT)}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--public', action='store_true', help='忽略 brand.local.json，仅同步公开配置')
    try:
        apply(parser.parse_args().public)
    except (OSError, ValueError) as error:
        parser.exit(1, f'{error}\n')
