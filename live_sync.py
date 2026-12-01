"""Mirror a private original-message journal using an atomic durable cursor."""
import argparse
import json
import time
import urllib.parse
import urllib.request
import re
from astrbot_plugin_hub_bridge.media import inspect_image,save_images
from message_media import attach_images,checked_images

from store import Store,stable_id

LIVE_CID=stable_id('himeko-live','owner')


def prepare(store):
    with store.db() as db:
        db.executescript('''
            CREATE TABLE IF NOT EXISTS sync_cursors(id TEXT PRIMARY KEY,cursor INTEGER NOT NULL);
            CREATE TABLE IF NOT EXISTS live_delivery(message_id TEXT PRIMARY KEY,origin TEXT NOT NULL,
                status TEXT NOT NULL,event_seq INTEGER NOT NULL,request_id TEXT NOT NULL);
        ''')


def apply_page(store,page):
    items=page['items'];cursor=int(page['cursor'])
    if len(items)>500 or cursor<0 or int(page['latest'])<cursor:raise ValueError('Invalid or rewound live feed')
    now=time.time()
    with store.db() as db:
        previous=db.execute("SELECT cursor FROM sync_cursors WHERE id='himeko-live'").fetchone()
        before=previous[0] if previous else 0
        if cursor<before:raise ValueError('Journal cursor went backwards; manual recovery required')
        if items:
            db.execute('''INSERT INTO conversations(id,source,source_id,name,kind,sync_enabled,coverage,last_sync)
                VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET last_sync=excluded.last_sync,coverage=excluded.coverage''',
                (LIVE_CID,'himeko-live','owner','姬子 · 微信与应用','himeko',1,'微信与应用原始收发事件；新图片和动图同步保留。早期只留文字说明的媒体不代表已取得原文件。',now))
        for item in items:
            if item['origin'] not in ('wechat','app') or item['role'] not in ('user','assistant') or not 0<int(item['cursor'])<=cursor:raise ValueError('Invalid journal event')
            mid=stable_id('himeko-live',item['event_id']);stamp=float(item['occurred_at'])
            if not 0<stamp<4102444800:raise ValueError('Invalid message time')
            old=db.execute('SELECT text,timestamp FROM messages WHERE id=?',(mid,)).fetchone()
            if old and (old['text']!=item['text'] or old['timestamp']!=stamp):raise ValueError('Immutable original changed')
            origin='微信' if item['origin']=='wechat' else '应用'
            db.execute('''INSERT OR IGNORE INTO messages(id,conversation_id,source_id,sender,role,text,timestamp,
                sort_key,message_type,provenance,imported_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)''',
                (mid,LIVE_CID,item['event_id'],'我' if item['role']=='user' else '姬子','self' if item['role']=='user' else 'assistant',item['text'],stamp,stamp,'text',origin+'原始收发事件 · 图片按实际取得文件显示',now))
            db.execute('''INSERT INTO live_delivery VALUES(?,?,?,?,?) ON CONFLICT(message_id) DO UPDATE SET
                status=excluded.status,event_seq=excluded.event_seq''',(mid,item['origin'],item['status'],item['cursor'],item['request_id']))
            if item.get('images'):attach_images(db,mid,checked_images(store.root,item['images']))
        db.execute("INSERT INTO sync_cursors VALUES('himeko-live',?) ON CONFLICT(id) DO UPDATE SET cursor=excluded.cursor",(cursor,))
        db.execute("INSERT INTO sources VALUES('himeko-live',?,'ok',?) ON CONFLICT(id) DO UPDATE SET last_sync=excluded.last_sync,status='ok',detail=excluded.detail",(now,'微信与应用原始消息同步正常；游标 '+str(cursor)))


def synchronize(store):
    with store.db() as db:
        scope=db.execute('SELECT sync_enabled FROM conversations WHERE id=?',(LIVE_CID,)).fetchone()
        if scope and not scope[0]:
            db.execute("UPDATE sources SET status='paused',detail='已暂停原始消息向资料库同步；恢复后从断点补齐' WHERE id='himeko-live'")
            return False
    config=json.loads((store.root/'chat-bridge.json').read_text('utf-8'))
    with store.db() as db:row=db.execute("SELECT cursor FROM sync_cursors WHERE id='himeko-live'").fetchone()
    after=row[0] if row else 0
    req=urllib.request.Request(config['url']+'/events?'+urllib.parse.urlencode({'after':after,'limit':300}),headers={'Authorization':'Bearer '+config['token']})
    with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=10) as response:page=json.load(response)
    # Files are durable before the atomic message/cursor commit. A retry never loses an attachment.
    for item in page['items']:
        images=item.get('images',[])
        if not isinstance(images,list) or len(images)>12:raise ValueError('Invalid image list')
        for image in images:
            identity=image.get('id','')
            if not re.fullmatch(r'[0-9a-f]{64}',identity):raise ValueError('Invalid image identity')
            target=store.root/'message-media'/identity
            if not target.is_file():
                req=urllib.request.Request(config['url']+'/media/'+identity,headers={'Authorization':'Bearer '+config['token']})
                with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req,timeout=20) as response:raw=response.read(12*1024*1024+1)
                info=inspect_image(raw)
                if info['id']!=identity or info['mime']!=image['mime']:raise ValueError('Image integrity mismatch')
                save_images(target.parent,[info])
    apply_page(store,page)
    return page['cursor']<page['latest']


if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--data',required=True);parser.add_argument('--loop',action='store_true');args=parser.parse_args()
    store=Store(args.data);prepare(store)
    while True:
        more=False
        try:more=synchronize(store)
        except Exception as exc:
            with store.db() as db:db.execute("INSERT INTO sources VALUES('himeko-live',NULL,'error',?) ON CONFLICT(id) DO UPDATE SET status='error',detail=excluded.detail",('连接中断，已有原文保留；恢复后从断点补齐（'+type(exc).__name__+'）',))
        if not args.loop:break
        time.sleep(.1 if more else 2)
