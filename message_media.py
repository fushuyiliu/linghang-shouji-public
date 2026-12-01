"""Authenticated archive images. Original message text is kept separately."""
import re
import hmac

from flask import abort,send_file,request,jsonify
from astrbot_plugin_hub_bridge.media import inspect_image,save_images


def images_for(db,mid):
    images=[{'id':r['image_id'],'url':'/api/message-media/'+r['image_id'],'mime':r['mime'],
             'animated':bool(r['animated']),'width':r['width'],'height':r['height']}
            for r in db.execute('SELECT * FROM message_images WHERE message_id=? ORDER BY position',(mid,))]
    if not images and db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='chat_images'").fetchone():
        images=[{'id':r['image_id'],'url':'/api/chat/images/'+r['image_id'],'mime':r['mime']} for r in db.execute('''
            SELECT i.* FROM messages m
            LEFT JOIN live_delivery d ON d.message_id=m.id AND d.origin='app'
            JOIN conversations c ON c.id=m.conversation_id
            JOIN chat_images i ON i.request_id=d.request_id
                OR (c.source='himeko-app' AND m.source_id=i.request_id||'-0')
            WHERE m.id=? AND m.role='self' ORDER BY i.position''',(mid,))]
    return images


def attach_images(db,mid,images):
    for position,image in enumerate(images):
        slot=image.get('position',position)
        old=db.execute('SELECT image_id FROM message_images WHERE message_id=? AND position=?',(mid,slot)).fetchone()
        if old and old[0]!=image['id']:raise ValueError('Original image changed')
        db.execute('INSERT OR IGNORE INTO message_images VALUES(?,?,?,?,?,?,?)',
                   (mid,slot,image['id'],image['mime'],int(image.get('animated',False)),image.get('width',0),image.get('height',0)))


def checked_images(root,images):
    if not isinstance(images,list) or len(images)>12:raise ValueError('图片列表无效')
    result=[]
    for position,image in enumerate(images):
        identity=image.get('id','') if isinstance(image,dict) else ''
        if not isinstance(identity,str) or not re.fullmatch(r'[0-9a-f]{64}',identity):raise ValueError('图片编号无效')
        path=root/'message-media'/identity
        if not path.is_file() or path.stat().st_size>12*1024*1024:raise ValueError('图片文件尚未取得')
        info=inspect_image(path.read_bytes());info.pop('bytes')
        if info['id']!=identity:raise ValueError('图片校验失败')
        slot=image.get('position',position)
        if type(slot) is not int or not 0<=slot<1000:raise ValueError('图片位置无效')
        result.append(info|{'position':slot})
    return result


def install_media(app,store):
    @app.post('/api/connector/media')
    def connector_media_upload():
        source=request.args.get('source_id','')
        with store.db() as db:
            conversation=db.execute("SELECT * FROM conversations WHERE source='wechat-cli' AND source_id=? AND ignored=0",(source,)).fetchone()
            if not conversation:abort(403)
            jid=request.args.get('job','')
            if jid:
                job=db.execute('SELECT * FROM history_sync_jobs WHERE id=? AND conversation_id=?',(jid,conversation['id'])).fetchone()
                if not job or job['status']!='running' or not hmac.compare_digest(job['lease_token'],request.headers.get('X-History-Lease','')):abort(403)
            elif not conversation['sync_enabled']:abort(403)
        if request.content_length is None or not 0<request.content_length<=7*1024*1024:abort(413)
        image=inspect_image(request.get_data(),7*1024*1024)
        save_images(store.root/'message-media',[image])
        return jsonify({k:v for k,v in image.items() if k!='bytes'})

    @app.get('/api/message-media/<identity>')
    def archived_image_file(identity):
        if not re.fullmatch(r'[0-9a-f]{64}',identity):abort(404)
        with store.db() as db:
            row=db.execute('''SELECT i.mime FROM message_images i JOIN messages m ON m.id=i.message_id
                JOIN conversations c ON c.id=m.conversation_id WHERE i.image_id=? AND c.ignored=0 LIMIT 1''',(identity,)).fetchone()
        path=store.root/'message-media'/identity
        if not row or not path.is_file():abort(404)
        return send_file(path,mimetype=row['mime'],conditional=True)
