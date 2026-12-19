"""Builds the one-file demo (demo/ultrawide-dash-demo.html). The app itself needs no building."""
import base64, json, pathlib, re

R = pathlib.Path(__file__).parent
rd = lambda p: (R / p).read_text(encoding='utf8')
wr = lambda p, t: (R / p).write_text(t, encoding='utf8', newline='\n')

if (R / 'demo/data.json').exists():
    img = {p.stem: f"data:image/{'png' if p.suffix == '.png' else 'jpeg'};base64," + base64.b64encode(p.read_bytes()).decode()
           for p in sorted((R / 'demo/img').iterdir())}
    h = rd('index.html').replace('<link rel="stylesheet" href="app/style.css">', '<style>' + rd('app/style.css') + rd('demo/demo.css') + '</style>')
    h = h.replace('<title>Printer dashboard</title>', '<title>Printer dashboard demo</title>')
    h = h.replace('<body>', '<body><div id="wrap">').replace('<!-- Address', rd('demo/controls.html') + '</div>\n<!-- Address')
    out = []
    pics = {p.stem: 'data:image/jpeg;base64,' + base64.b64encode(p.read_bytes()).decode() for p in sorted((R / 'app/backgrounds').iterdir())}
    for s in re.findall(r'<script src="([^"]+)"></script>', h):
        if s == 'app/cards.js':
            out.append('<script>const DEFAULT_CONF=' + json.dumps(rd('examples/voron-2.4-box-turtle.conf')) + ',DEMO_DATA=' + rd('demo/data.json').replace('</', '<\\/') + ',DEMO_IMG=' + json.dumps(img) + ';self.DEMO_PICS=' + json.dumps(pics) + ';</script>')
            out.append('<script>' + rd('demo/demo.js') + '</script>')
        out.append('<script>' + rd(s).replace('</script', '<\\/script') + '</script>')
    out.append('<script>' + rd('demo/panel.js') + '</script>')
    h = re.sub(r'<script src=.*</script>', lambda m: '\n'.join(out), h, flags=re.S)
    h = h.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n<!-- Made by build.py from app/ and demo/. Change those and build again; edits here are lost. -->', 1)
    wr('demo/ultrawide-dash-demo.html', h)
    print('demo', len(h) // 1024, 'KB')
