// Bundled alongside the adapter-node handler so both listeners use the same
// helper. The only argument is the validated page number. Input, output,
// profile and private UNO pipe all belong to one temporary conversion job.
export const drawCdrPage = String.raw`import os, signal, subprocess, sys, time, uuid
from pathlib import Path
try:
    import uno
    from com.sun.star.beans import PropertyValue
except ImportError:
    sys.exit(78)

def props(**kwargs):
    return tuple(PropertyValue(Name=k, Value=v) for k,v in kwargs.items())

def export(desktop):
    doc = desktop.loadComponentFromURL(Path("input.cdr").resolve().as_uri(), "_blank", 0, props(
        FilterName="Corel Draw Document", Hidden=True, Silent=True, ReadOnly=False,
        MacroExecutionMode=0, UpdateDocMode=0))
    if not doc or not doc.supportsService("com.sun.star.drawing.DrawingDocument"):
        raise ValueError("format")
    try:
        index = int(sys.argv[1])-1
        pages = doc.getDrawPages()
        if index < 0 or index >= pages.getCount():
            sys.exit(65)
        sheet = pages.getByIndex(index)
        fit(sheet)
        opts = props(PageRange=str(index+1),UseLosslessCompression=True,ReduceImageResolution=False)
        doc.storeToURL(Path("input.pdf").resolve().as_uri(),props(
            FilterName="draw_pdf_Export",FilterData=uno.Any("[]com.sun.star.beans.PropertyValue",opts)))
    finally:
        doc.close(True)

def fit(sheet):
    if sheet.getCount() > 20000:
        sys.exit(66)
    # Draw units are hundredths of a millimetre. BoundRect includes strokes
    # and rotation. Move each top-level group only once, without scaling it.
    shapes = [sheet.getByIndex(i) for i in range(sheet.getCount())]
    boxes = [s.BoundRect for s in shapes]
    if not boxes:
        sys.exit(67)
    left, top = min(b.X for b in boxes), min(b.Y for b in boxes)
    right, bottom = max(b.X+b.Width for b in boxes), max(b.Y+b.Height for b in boxes)
    if left >= -5 and top >= -5 and right <= sheet.Width+5 and bottom <= sheet.Height+5:
        return
    margin = 200  # 2 mm, with room for the PDF page limit
    width, height = right-left+2*margin, bottom-top+2*margin
    if max(width,height) > 507000:
        sys.exit(66)
    sheet.Width, sheet.Height = width, height
    if sheet.Width != width or sheet.Height != height:
        sys.exit(66)
    for s in shapes:
        p = s.getPosition()
        p.X, p.Y = p.X-left+margin, p.Y-top+margin
        s.setPosition(p)


def stop(*args):
    raise SystemExit(70)

channel = "pipe,name=oms"+uuid.uuid4().hex+";urp;"
ctx = uno.getComponentContext()
resolver = ctx.ServiceManager.createInstanceWithContext("com.sun.star.bridge.UnoUrlResolver",ctx)
proc = subprocess.Popen(["soffice", "-env:UserInstallation="+Path("profile").resolve().as_uri(),
    "--headless", "--invisible", "--nologo", "--norestore", "--nodefault", "--nofirststartwizard",
    "--accept="+channel+"StarOffice.ComponentContext"],start_new_session=True,stdin=subprocess.DEVNULL)
signal.signal(signal.SIGTERM,stop)
signal.signal(signal.SIGALRM,stop)
signal.alarm(32)
try:
    for _ in range(150):
        if proc.poll() is not None:
            raise RuntimeError("no draw")
        try:
            remote = resolver.resolve("uno:"+channel+"StarOffice.ComponentContext")
            break
        except Exception:
            time.sleep(.05)
    else:
        sys.exit(70)
    desktop = remote.ServiceManager.createInstanceWithContext("com.sun.star.frame.Desktop",remote)
    export(desktop)
    desktop.terminate()
finally:
    signal.alarm(0)
    signal.signal(signal.SIGTERM,signal.SIG_IGN)
    try: os.killpg(proc.pid,signal.SIGKILL)
    except ProcessLookupError: pass
    proc.wait()
`;
