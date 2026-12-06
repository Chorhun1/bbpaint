# Generates the built-in icons (src/assets/icons) as 24px line icons: python3 scripts/gen-icons.py src/assets/icons
import os, sys
OUT = sys.argv[1]
K = '#000000'
F = f'fill="{K}" stroke="none"'          # solid fill
FS = f'fill="{K}"'                        # fill + keep stroke
def svg(body, sw=1.6):
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="1.5 1.5 21 21" fill="none" stroke="{K}" '
            f'stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round">{body}</svg>\n')

trash = '<path d="M4.5 6.5h15"/><path d="M9.5 6.5V4.8c0-.7.5-1.2 1.2-1.2h2.6c.7 0 1.2.5 1.2 1.2v1.7"/><path d="M6.3 6.5l.9 12.6c.1 1 .9 1.7 1.9 1.7h5.8c1 0 1.8-.7 1.9-1.7l.9-12.6"/><path d="M10.2 10.5v6.5M13.8 10.5v6.5"/>'
eye = '<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>'
lock_body = '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M12 14.5v2.5"/>'
folder = '<path d="M3 7.2c0-1.1.9-2 2-2h4l2 2.3h8c1.1 0 2 .9 2 2v8.3c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2z"/>'
link_a = '<path d="M10 13.5a4 4 0 0 0 5.7.3l2.8-2.8a4 4 0 0 0-5.7-5.7l-1.5 1.5"/>'
link_b = '<path d="M14 10.5a4 4 0 0 0-5.7-.3L5.5 13a4 4 0 0 0 5.7 5.7l1.5-1.5"/>'
def tri_l(x, y): return f'<path d="M{x} {y-6}L{x-7} {y}L{x} {y+6}z" {F}/>'
def tri_r(x, y): return f'<path d="M{x} {y-6}L{x+7} {y}L{x} {y+6}z" {F}/>'

I = {
# ---------- tools ----------
'tool-pointer': f'<path d="M6 3.5v15.2l4.1-3.9 2.7 6.1 2.6-1.2-2.7-5.9h5.6z" {FS} stroke-width="1.2"/>',
'tool-brush': '<path d="M15.6 4.4l4 4L9 19l-5.3 1.3L5 15z"/><path d="M13.4 6.6l4 4"/><path d="M5 15l4 4"/>',
'tool-eraser': '<path d="M14.2 4.6l5.2 5.2c.8.8.8 2 0 2.8L11.6 20.4H7.3l-3-3c-.8-.8-.8-2 0-2.8l7.1-7.1z"/><path d="M9.2 9.7l5.1 5.1"/><path d="M11.6 20.4H20"/>',
'tool-bucket': f'<path d="M10.5 3.5l8 8-6.7 6.7c-.8.8-2 .8-2.8 0L3.8 13c-.8-.8-.8-2 0-2.8z"/><path d="M4 11.8h14.3"/><path d="M8 6l-2.7-2.7"/><path d="M20.3 14.5s1.9 2.4 1.9 3.6a1.9 1.9 0 0 1-3.8 0c0-1.2 1.9-3.6 1.9-3.6z" {FS} stroke-width="1"/>',
'tool-shape-rect': '<rect x="4" y="5" width="16" height="14" rx="1.5"/>',
'tool-shape-ellipse': '<ellipse cx="12" cy="12" rx="8.5" ry="7"/>',
'tool-shape-line': f'<path d="M5.5 18.5l13-13"/><circle cx="5.5" cy="18.5" r="1.8" {F}/><circle cx="18.5" cy="5.5" r="1.8" {F}/>',
'tool-shape-polygon': '<path d="M12 3.5l8.2 6-3.1 9.7H6.9L3.8 9.5z"/>',
'tool-shape-star': '<path d="M12 3.3l2.6 5.4 5.9.8-4.3 4.1 1.1 5.9L12 16.7l-5.3 2.8 1.1-5.9-4.3-4.1 5.9-.8z"/>',
'tool-shading': f'<circle cx="12" cy="12" r="8.5"/><path d="M6 18L18 6"/>' + ''.join(f'<rect x="{x-0.75:.2f}" y="{y-0.75:.2f}" width="1.5" height="1.5" {F}/>' for y in [10.5, 13.3, 16.1, 18.9] for x in [10.5, 13.3, 16.1, 18.9] if (x-12)**2+(y-12)**2 < 46 and x + y > 26),
'tool-gradient': f'<rect x="3.5" y="5" width="17" height="14" rx="1.5"/><rect x="5.2" y="6.6" width="3.4" height="10.8" {F}/><rect x="8.6" y="6.6" width="3.4" height="10.8" {F} opacity=".7"/><rect x="12" y="6.6" width="3.4" height="10.8" {F} opacity=".42"/><rect x="15.4" y="6.6" width="3.4" height="10.8" {F} opacity=".18"/>',
'tool-eyedropper': '<path d="M16.5 3.8a2.5 2.5 0 0 1 3.6 3.6l-2.6 2.6.8.8-1.6 1.6-4.5-4.5 1.6-1.6.8.8z"/><path d="M12 8.8l-7.4 7.4-.8 3.2 1.2 1.2 3.2-.8 7.4-7.4"/>',
'tool-wand-contiguous': f'<path d="M4 20L14.5 9.5"/><path d="M13 8l3 3"/><path d="M17.5 2.8l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" {FS} stroke-width="1"/><path d="M8.5 4.2v2.6M7.2 5.5h2.6M19.5 12.2v2.6M18.2 13.5h2.6" stroke-width="1.3"/>',
'tool-wand-global': f'<path d="M4 20L14.5 9.5"/><path d="M13 8l3 3"/><path d="M17.5 2.8l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7z" {FS} stroke-width="1"/><circle cx="7.5" cy="5" r="1.3" {F}/><circle cx="20" cy="12.5" r="1.3" {F}/><circle cx="11" cy="3" r=".9" {F}/><circle cx="21" cy="17" r=".9" {F}/>',
'tool-select-rect': '<rect x="4" y="5" width="16" height="14" rx=".5" stroke-dasharray="2.6 2.2"/>',
'tool-select-ellipse': '<ellipse cx="12" cy="12" rx="8.5" ry="7" stroke-dasharray="2.6 2.2"/>',
'tool-lasso': '<path d="M7.6 16.2C5 15.1 3.5 13.3 3.5 11.2c0-3.9 3.8-7 8.5-7s8.5 3.1 8.5 7-3.8 7-8.5 7c-.8 0-1.6-.1-2.4-.3"/><path d="M8.6 15.4c-1.2.4-1.8 1.4-1.4 2.4.5 1.1 2 1.2 2.7.4.6-.7.3-1.9-.6-2.4"/><path d="M8.3 18.4c-.6 1-1.6 1.7-2.7 2.1"/>',
'tool-move': '<path d="M12 3v18M3 12h18"/><path d="M9.5 5.5L12 3l2.5 2.5M9.5 18.5L12 21l2.5-2.5M5.5 9.5L3 12l2.5 2.5M18.5 9.5L21 12l-2.5 2.5"/>',
'tool-hand': '<path d="M8.5 12.5V5.8a1.4 1.4 0 0 1 2.8 0v5.2M11.3 10.5V4.4a1.4 1.4 0 0 1 2.8 0v6.1M14.1 10.6V5.8a1.4 1.4 0 0 1 2.8 0v6.8M16.9 11.4a1.4 1.4 0 0 1 2.8 0v3.4c0 3.6-2.8 6.4-6.4 6.4h-1c-2.1 0-3.4-.8-4.6-2.4l-3.3-4.5a1.5 1.5 0 0 1 2.3-1.9l1.8 2"/>',
'tool-text': '<path d="M5 7V4.5h14V7"/><path d="M12 4.5v15"/><path d="M9 19.5h6"/>',
# ---------- layers ----------
'layer-visible': eye,
'layer-hidden': '<path d="M4 4l16 16"/><path d="M9.9 5.8c.7-.2 1.4-.3 2.1-.3 6 0 9.5 6.5 9.5 6.5s-1 1.8-2.8 3.5"/><path d="M15.9 17.2c-1.2.8-2.5 1.3-3.9 1.3-6 0-9.5-6.5-9.5-6.5s1.2-2.3 3.4-4.2"/><path d="M10 10a3 3 0 0 0 4.1 4.1"/>',
'layer-lock': '<path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>' + lock_body,
'layer-unlock': '<path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.7"/>' + lock_body,
'layer-new': '<path d="M14 3.5H6.5c-1.1 0-2 .9-2 2v13c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V9z"/><path d="M14 3.5V9h5.5"/><path d="M12 11.5v6M9 14.5h6"/>',
'layer-new-group': folder + '<path d="M12 10.5v6M9 13.5h6"/>',
'layer-duplicate': '<rect x="8" y="8" width="12.5" height="12.5" rx="2"/><path d="M16 8V5.5c0-1.1-.9-2-2-2H5.5c-1.1 0-2 .9-2 2V14c0 1.1.9 2 2 2H8"/>',
'layer-delete': trash,
'layer-merge': '<path d="M12 3.5v8.5"/><path d="M8.5 8.5L12 12l3.5-3.5"/><path d="M3.5 15.5l8.5 4.5 8.5-4.5"/><path d="M6.5 13.9l-3 1.6M17.5 13.9l3 1.6"/>',
'layer-group-closed': folder,
'layer-group-open': '<path d="M3 17.5V7.2c0-1.1.9-2 2-2h4l2 2.3h6.5c1.1 0 2 .9 2 2v1.3"/><path d="M3 17.5l2.6-6.1c.3-.7 1-1.1 1.8-1.1h13.1c.9 0 1.4.9 1.1 1.7l-2.4 5.9c-.3.7-1 1.1-1.8 1.1H4.8c-1 0-1.8-.7-1.8-1.5z"/>',
'layer-adjust': f'<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" {F}/>',
'layer-clip': '<path d="M7 4v8.5a3.5 3.5 0 0 0 3.5 3.5H19"/><path d="M15.5 12.5L19 16l-3.5 3.5"/>',
'layer-mask': f'<path fill-rule="evenodd" d="M5 4.5h14c1.1 0 2 .9 2 2v11c0 1.1-.9 2-2 2H5c-1.1 0-2-.9-2-2v-11c0-1.1.9-2 2-2zM12 7.6a4.4 4.4 0 1 0 0 8.8a4.4 4.4 0 1 0 0-8.8z" {F}/>',
'alpha-lock': f'<rect x="3.5" y="3.5" width="13" height="13" rx="1.5"/><rect x="3.5" y="3.5" width="4.3" height="4.3" {F}/><rect x="12.2" y="3.5" width="4.3" height="4.3" {F}/><rect x="7.8" y="7.8" width="4.4" height="4.4" {F}/><rect x="3.5" y="12.2" width="4.3" height="4.3" {F}/><path d="M16.4 15.6v-1.4a2.1 2.1 0 0 1 4.2 0v1.4"/><rect x="14.8" y="15.6" width="7.4" height="5.6" rx="1" {FS} stroke-width="1.2"/>',
# ---------- frames / animation ----------
'anim-play': f'<path d="M7.5 4.8v14.4c0 .8.9 1.3 1.6.8l10.4-7.2c.6-.4.6-1.2 0-1.6L9.1 4c-.7-.5-1.6 0-1.6.8z" {FS}/>',
'anim-stop': f'<rect x="5.5" y="5.5" width="13" height="13" rx="2" {FS}/>',
'anim-first': '<path d="M5 5.5v13"/>' + f'<path d="M12.5 6.5L7.5 12l5 5.5z" {FS}/><path d="M19 6.5L14 12l5 5.5z" {FS}/>',
'anim-prev': '<path d="M6.5 5.5v13"/>' + f'<path d="M17.5 6L10 12l7.5 6z" {FS}/>',
'anim-next': '<path d="M17.5 5.5v13"/>' + f'<path d="M6.5 6L14 12l-7.5 6z" {FS}/>',
'anim-last': '<path d="M19 5.5v13"/>' + f'<path d="M11.5 6.5l5 5.5-5 5.5z" {FS}/><path d="M5 6.5L10 12l-5 5.5z" {FS}/>',
'frame-new': '<rect x="3.5" y="5.5" width="17" height="13" rx="1.5"/><path d="M7 5.5v13M17 5.5v13"/><path d="M12 9.5v5M9.5 12h5"/>',
'frame-duplicate': '<rect x="7.5" y="8" width="13" height="11" rx="1.5"/><path d="M16.5 8V6.5c0-.8-.7-1.5-1.5-1.5H5c-.8 0-1.5.7-1.5 1.5v8c0 .8.7 1.5 1.5 1.5h2.5"/><path d="M11 8v11M17 8v11"/>',
'frame-delete': trash,
'onion': f'<circle cx="8" cy="12" r="5" opacity=".45"/><circle cx="12" cy="12" r="5" opacity=".7"/><circle cx="16" cy="12" r="5" {FS} fill-opacity=".25"/>',
'cel-link': link_a + link_b,
'tag': f'<path d="M3.5 5.5v5.3c0 .5.2 1 .6 1.4l8.2 8.2c.8.8 2 .8 2.8 0l5.4-5.4c.8-.8.8-2 0-2.8L12.3 4.1c-.4-.4-.9-.6-1.4-.6H5.5c-1.1 0-2 .9-2 2z"/><circle cx="8" cy="8" r="1.5" {F}/>',
# ---------- mirror / drawing aids ----------
'mirror-horizontal': f'<path d="M12 3v18" stroke-dasharray="2 2.2"/><path d="M9 6.5v11L3.5 12z" {FS}/><path d="M15 6.5v11l5.5-5.5z"/>',
'mirror-vertical': f'<path d="M3 12h18" stroke-dasharray="2 2.2"/><path d="M6.5 9h11L12 3.5z" {FS}/><path d="M6.5 15h11L12 20.5z"/>',
'mirror-diagonal-down': f'<path d="M4 4l16 16" stroke-dasharray="2 2.2"/><path d="M8 5.5h11v11z" {FS}/><path d="M5.5 8v11h11z"/>',
'mirror-diagonal-up': f'<path d="M4 20L20 4" stroke-dasharray="2 2.2"/><path d="M5.5 16V5h11z" {FS}/><path d="M8 18.5h11v-11z"/>',
'mirror-fill-select': f'<path d="M12 2.5v19" stroke-dasharray="2 2.2"/><rect x="3" y="6.5" width="6.5" height="11" rx=".5" stroke-dasharray="2 1.7"/><rect x="14.5" y="6.5" width="6.5" height="11" rx=".5" stroke-dasharray="2 1.7"/><path d="M6.25 9.4s2 2.4 2 3.7a2 2 0 0 1-4 0c0-1.3 2-3.7 2-3.7z" {F}/><path d="M17.75 9.4s2 2.4 2 3.7a2 2 0 0 1-4 0c0-1.3 2-3.7 2-3.7z" {F}/>',
'flip-h': f'<path d="M12 3v18" stroke-dasharray="2 2.2"/><path d="M9.5 6.5L3.5 17.5h6z" {FS}/><path d="M14.5 6.5l6 11h-6z"/>',
'flip-v': f'<path d="M3 12h18" stroke-dasharray="2 2.2"/><path d="M6.5 9.5l11-6v6z" {FS}/><path d="M6.5 14.5l11 6v-6z"/>',
'mirror-menu': '<path d="M7 10l5 5 5-5"/>',
'pixel-perfect': f'<path d="M4 20h4v-4h4v-4h4V8h4V4" stroke-width="1.8"/><rect x="2.8" y="18.8" width="2.4" height="2.4" {F}/><rect x="18.8" y="2.8" width="2.4" height="2.4" {F}/>',
'pressure': f'<path d="M4 19.5c3.5-.2 6.2-1.6 8.7-4.1l6.8-6.8c.8-.8.8-2 0-2.8s-2-.8-2.8 0l-6.8 6.8C7.4 15.1 5.9 16.9 4 19.5z" {FS} fill-opacity=".2"/><path d="M15.2 7.6l1.4 1.4"/>',
'grid': '<rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/>',
'guide': f'<path d="M3 9h18M15 3v18" stroke-dasharray="2.4 2.2"/><path d="M3 6.5V11.5" stroke-width="1.8"/><path d="M12.5 21h5" stroke-width="1.8"/>',
'ruler': '<path d="M3.5 15.8L15.8 3.5l4.7 4.7L8.2 20.5z"/><path d="M7.4 11.9l1.8 1.8M10 9.3l1.2 1.2M12.6 6.7l1.8 1.8M15.2 4.1l1.2 1.2"/>',
'anchor': f'<rect x="3.5" y="3.5" width="17" height="17" rx="1.5"/><circle cx="12" cy="12" r="2.2" {F}/><path d="M12 6.5v2M12 15.5v2M6.5 12h2M15.5 12h2"/>',
# ---------- colour ----------
'color-swap': '<path d="M5 11V9.5A4.5 4.5 0 0 1 9.5 5H17"/><path d="M14.5 2.5L17 5l-2.5 2.5"/><path d="M19 13v1.5a4.5 4.5 0 0 1-4.5 4.5H7"/><path d="M9.5 21.5L7 19l2.5-2.5"/>',
'color-add': '<path d="M12 5v14M5 12h14" stroke-width="1.9"/>',
'color-picker-screen': '<rect x="2.5" y="4" width="19" height="13" rx="1.5"/><path d="M8.5 21h7M12 17v4"/><circle cx="12" cy="10.5" r="3"/><path d="M12 6v1.5M12 13.5V15M7.5 10.5H9M15 10.5h1.5"/>',
'bg-checker': f'<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M4 4h4v4H4zM12 4h4v4h-4zM8 8h4v4H8zM16 8h4v4h-4zM4 12h4v4H4zM12 12h4v4h-4zM8 16h4v4H8zM16 16h4v4h-4z" {F} stroke="none"/>',
'bg-solid': f'<rect x="4" y="4" width="16" height="16" rx="1.5" {F}/>',
'palette-new': '<path d="M6 3.5h8l4 4V20a.5.5 0 0 1-.5.5h-11A.5.5 0 0 1 6 20z"/><path d="M14 3.5v4h4"/><path d="M12 10.5v7M8.5 14h7" stroke-width="1.8"/>',
'palette-save': '<path d="M5 4h11l3 3v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z"/><path d="M8 4v5h7V4"/><rect x="8" y="13" width="8" height="5" rx=".5"/>',
'palette-rename': '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
'file-import': '<path d="M12 3.5v11M7.5 10l4.5 4.5 4.5-4.5"/><path d="M4.5 15v4a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4"/>',
'file-export': '<path d="M12 14.5v-11M7.5 8L12 3.5 16.5 8"/><path d="M4.5 15v4a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4"/>',
'star': '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z"/>',
'star-filled': f'<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8L3.5 9.7l5.9-.9z" {F}/>',
'palette-menu': f'<circle cx="5.5" cy="12" r="1.7" {F}/><circle cx="12" cy="12" r="1.7" {F}/><circle cx="18.5" cy="12" r="1.7" {F}/>',
'link-ratio': link_a + link_b,
'link-ratio-off': '<path d="M10 13.5a4 4 0 0 0 5.7.3l2.8-2.8a4 4 0 0 0-5.7-5.7l-1.5 1.5"/><path d="M14 10.5a4 4 0 0 0-5.7-.3L5.5 13a4 4 0 0 0 5.7 5.7l1.5-1.5"/><path d="M3.5 3.5l17 17" stroke-width="1.8"/>',
# ---------- panels ----------
'panel-close': '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke-width="1.8"/>',
'panel-collapse': '<path d="M7 10l5 5 5-5" stroke-width="1.8"/>',
'panel-expand': '<path d="M7 14l5-5 5 5" stroke-width="1.8"/>',
'panel-menu': '<path d="M5 7h14M5 12h14M5 17h14" stroke-width="1.8"/>',
'panel-float': '<rect x="3.5" y="8.5" width="12" height="12" rx="1.5"/><path d="M10.5 3.5h10v10"/><path d="M20.5 3.5l-8.5 8.5"/>',
'panel-lock': '<path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>' + lock_body,
}
os.makedirs(OUT, exist_ok=True)
special_sw = {}
for k, body in I.items():
    open(os.path.join(OUT, f'{k}.svg'), 'w').write(svg(body))
print(len(I))
