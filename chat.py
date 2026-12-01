"""Read-only compatibility endpoints for the retired app chat."""
import re

from flask import abort,jsonify,request,send_file
from live_sync import prepare,LIVE_CID
from message_media import images_for


def install_chat(app,store):
    prepare(store)
    with store.db() as db:
        db.execute('CREATE TABLE IF NOT EXISTS chat_turns(id TEXT PRIMARY KEY,text TEXT NOT NULL,response TEXT NOT NULL DEFAULT \'\',status TEXT NOT NULL,created_at REAL NOT NULL,finished_at REAL)')
        if 'payload_hash' not in {r['name'] for r in db.execute('PRAGMA table_info(chat_turns)')}:
            db.execute('ALTER TABLE chat_turns ADD COLUMN payload_hash TEXT')
        db.execute('CREATE TABLE IF NOT EXISTS chat_images(request_id TEXT NOT NULL,position INTEGER NOT NULL,image_id TEXT NOT NULL,mime TEXT NOT NULL,PRIMARY KEY(request_id,position))')

    def attachments(db,key):
        return [{'id':r['image_id'],'url':'/api/chat/images/'+r['image_id'],'mime':r['mime']} for r in db.execute('SELECT * FROM chat_images WHERE request_id=? ORDER BY position',(key,))]

    @app.get('/api/chat/images/<image_id>')
    def image_file(image_id):
        if not re.fullmatch(r'[0-9a-f]{64}',image_id):abort(404)
        with store.db() as db:
            row=db.execute('SELECT mime FROM chat_images WHERE image_id=? LIMIT 1',(image_id,)).fetchone()
        path=store.root/'chat-images'/image_id
        if not row or not path.is_file():abort(404)
        return send_file(path,mimetype=row['mime'],conditional=True)

    @app.get('/api/chat/status')
    def chat_status():
        return jsonify(online=False, retired=True, reason='聊天已迁至 QQ 私聊')

    @app.get('/api/chat/timeline')
    def timeline():
        before=request.args.get('before')
        with store.db() as db:
            condition='';values=[LIVE_CID]
            if before:
                anchor=db.execute('SELECT sort_key,id FROM messages WHERE id=? AND conversation_id=?',(before,LIVE_CID)).fetchone()
                if not anchor:abort(400,'阅读位置不存在')
                condition=' AND (m.sort_key,m.id)<(?,?)';values.extend([anchor['sort_key'],anchor['id']])
            rows=[dict(r) for r in db.execute('''SELECT m.*,d.origin,d.request_id,d.status AS delivery_status FROM messages m
                JOIN live_delivery d ON d.message_id=m.id WHERE m.conversation_id=?'''+condition+' ORDER BY m.sort_key DESC,m.id DESC LIMIT 101',values)]
            source=db.execute("SELECT * FROM sources WHERE id='himeko-live'").fetchone()
            for row in rows:
                row['images']=images_for(db,row['id'])
                if not row['images'] and row['origin']=='app' and row['role']=='self':row['images']=attachments(db,row['request_id'])
        return jsonify(items=list(reversed(rows[:100])),has_more=len(rows)>100,sync=dict(source) if source else None)

    @app.post('/api/chat/turns')
    def send():
        abort(410, '聊天已迁至 QQ 私聊')

    @app.get('/api/chat/turns')
    def turns():
        with store.db() as db:
            rows=[dict(r) for r in db.execute('SELECT * FROM (SELECT * FROM chat_turns ORDER BY created_at DESC LIMIT 100) ORDER BY created_at')]
            for row in rows:
                row['images']=attachments(db,row['id'])
                row.pop('payload_hash',None)
        return jsonify(items=rows)
