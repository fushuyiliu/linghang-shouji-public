"""Extract the public article selected by the owner; never accept cookies or local URLs."""
import html
import ipaddress
import re
import socket
import urllib.parse
import urllib.request
from html.parser import HTMLParser


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def public_article_url(url):
    p = urllib.parse.urlsplit(url.strip())
    if p.scheme not in ('http', 'https') or p.hostname != 'mp.weixin.qq.com' or p.username or p.port not in (None, 80, 443):
        raise ValueError('请使用 mp.weixin.qq.com 的公众号文章链接')
    if p.path != '/s' and not p.path.startswith('/s/'):
        raise ValueError('请使用公众号文章分享链接')
    for result in socket.getaddrinfo(p.hostname, 443, type=socket.SOCK_STREAM):
        if not ipaddress.ip_address(result[4][0]).is_global:
            raise ValueError('文章地址不可访问')
    params = urllib.parse.parse_qs(p.query)
    keep = {k: params[k][0] for k in ('__biz','mid','idx','sn') if k in params}
    return urllib.parse.urlunsplit(('https', p.hostname, p.path, urllib.parse.urlencode(keep), ''))


class Extractor(HTMLParser):
    allowed = {'p','div','section','h1','h2','h3','h4','blockquote','ul','ol','li','strong','em','b','i','br','pre','code','span','a'}

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack, self.parts, self.texts = [], [], []
        self.active = False
        self.title_active = self.author_active = False
        self.title, self.author = [], []
        self.images = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.stack.append((tag, self.active, self.title_active, self.author_active))
        if a.get('id') == 'js_content':
            self.active = True
        if a.get('id') == 'activity-name':
            self.title_active = True
        if a.get('id') == 'js_name':
            self.author_active = True
        if tag in ('script','style','iframe','object'):
            self.active = self.title_active = self.author_active = False
        if self.active:
            if tag == 'img':
                src = a.get('data-src') or a.get('src', '')
                p = urllib.parse.urlsplit(src)
                if p.scheme in ('http','https') and p.hostname in ('mmbiz.qpic.cn','mmbiz.qlogo.cn'):
                    self.parts.append('<img loading="lazy" referrerpolicy="no-referrer" src="' + html.escape(src.replace('http://','https://',1), quote=True) + '" alt="文章图片">')
                    self.images += 1
            elif tag in self.allowed:
                attr = ''
                if tag == 'a' and a.get('href','').startswith('https://'):
                    attr = ' href="' + html.escape(a['href'], quote=True) + '" target="_blank" rel="noopener noreferrer"'
                self.parts.append('<' + tag + attr + '>')
        if tag in ('img','br','meta','input','link','hr','source','wbr'):
            self._pop(tag, close=False)

    def _pop(self, tag, close=True):
        for i in range(len(self.stack)-1, -1, -1):
            if self.stack[i][0] == tag:
                if close and self.active and tag in self.allowed:
                    self.parts.append('</'+tag+'>')
                    if tag in ('p','div','section','li','h2','h3','br'):
                        self.texts.append('\n')
                _, self.active, self.title_active, self.author_active = self.stack[i]
                del self.stack[i:]
                return

    def handle_endtag(self, tag):
        self._pop(tag)

    def handle_data(self, data):
        if self.title_active:
            self.title.append(data)
        if self.author_active:
            self.author.append(data)
        if self.active:
            self.parts.append(html.escape(data))
            self.texts.append(data)


def fetch_article(url):
    url = public_article_url(url)
    req = urllib.request.Request(url, headers={'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'})
    with urllib.request.build_opener(NoRedirect).open(req, timeout=25) as r:
        raw = r.read(8*1024*1024+1)
    if len(raw) > 8*1024*1024:
        raise ValueError('文章过大，请保留原文链接阅读')
    return {'url':url,**parse_article(raw.decode('utf-8', errors='replace'))}


def parse_article(raw):
    parser = Extractor()
    parser.feed(raw)
    text = re.sub(r'\n{3,}', '\n\n', ''.join(parser.texts)).strip()
    title = ''.join(parser.title).strip()
    if not title or len(text) < 30:
        raise ValueError('未取得正文，可能需要在微信中验证访问。链接已保留。')
    return {'title':title, 'author':''.join(parser.author).strip(), 'body':''.join(parser.parts), 'text':text}
