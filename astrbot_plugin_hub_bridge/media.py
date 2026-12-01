"""Shared bounded image envelope; no URLs or caller-selected filesystem paths."""
import base64
import binascii
import hashlib
import io
import json
import os
import warnings
import tempfile

MAX_IMAGES = 4
MAX_IMAGE_BYTES = 1024 * 1024
FORMATS = {'image/jpeg': 'JPEG', 'image/png': 'PNG', 'image/webp': 'WEBP', 'image/gif': 'GIF'}


def inspect_image(raw, maximum=12*1024*1024):
    try:return _inspect_image(raw,maximum)
    except Exception:raise ValueError('图片文件无效或超过允许的尺寸') from None


def _inspect_image(raw, maximum):
    """Inspect copied media without changing its bytes, transparency or animation."""
    if not raw or len(raw)>maximum:raise ValueError('图片为空或过大')
    from PIL import Image
    with warnings.catch_warnings():
        warnings.simplefilter('error', Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(raw)) as image:
            mime=next((m for m,f in FORMATS.items() if f==image.format),None)
            frames=getattr(image,'n_frames',1)
            if not mime or image.width*image.height>16_000_000 or frames>500 or image.width*image.height*frames>200_000_000:
                raise ValueError('图片类型或尺寸无效')
            result={'id':hashlib.sha256(raw).hexdigest(),'mime':mime,'width':image.width,
                    'height':image.height,'animated':frames>1,'size':len(raw),'bytes':raw}
        with Image.open(io.BytesIO(raw)) as image:image.verify()
    return result


def validate_images(images):
    if not isinstance(images, list) or len(images) > MAX_IMAGES:
        raise ValueError('每条消息最多添加 4 张图片')
    result = []
    for item in images:
        if not isinstance(item, dict) or set(item) != {'mime', 'data'}:
            raise ValueError('图片格式无效')
        mime, encoded = item['mime'], item['data']
        if not isinstance(mime, str) or mime not in FORMATS or not isinstance(encoded, str):
            raise ValueError('请使用 JPG、PNG、WebP 或 GIF 图片')
        if len(encoded) > 4 * ((MAX_IMAGE_BYTES + 2) // 3):
            raise ValueError('单张图片处理后不能超过 1 MB')
        try:
            raw = base64.b64decode(encoded, validate=True)
        except (ValueError, binascii.Error):
            raise ValueError('图片编码无效') from None
        if not raw or len(raw) > MAX_IMAGE_BYTES:
            raise ValueError('图片为空或超过 1 MB')
        try:
            info=inspect_image(raw,MAX_IMAGE_BYTES)
            if info['mime']!=mime:raise ValueError('图片类型不符')
        except Exception:
            raise ValueError('无法读取图片，请重新选择或转换为 JPG') from None
        result.append({'mime': mime, 'data': base64.b64encode(raw).decode('ascii'),
                       'id': hashlib.sha256(raw).hexdigest(), 'bytes': raw})
    return result


def envelope(images):
    return [{'mime': i['mime'], 'data': i['data']} for i in images]


def fingerprint(text, images):
    # Preserve idempotency for requests created before image support.
    if not images:
        return hashlib.sha256(text.encode()).hexdigest()
    value = {'text': text, 'images': [{'id': i['id'], 'mime': i['mime']} for i in images]}
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


def save_images(root, images):
    root.mkdir(parents=True, exist_ok=True)
    os.chmod(root, 0o700)
    paths = []
    for image in images:
        path = root / image['id']
        if path.exists():
            if hashlib.sha256(path.read_bytes()).hexdigest() != image['id']:
                raise ValueError('图片存储校验失败')
        else:
            pending=None
            try:
                with tempfile.NamedTemporaryFile(dir=root,prefix='.image-',delete=False) as out:
                    pending=out.name;os.chmod(pending,0o600)
                    out.write(image['bytes']);out.flush();os.fsync(out.fileno())
                os.replace(pending,path)
            finally:
                if pending and os.path.exists(pending):os.unlink(pending)
        paths.append(str(path.resolve()))
    return paths
