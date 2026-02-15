"""Flask application for the Cheatsheet Generator."""

import io
import json
import os
import re
import zipfile
from markupsafe import escape
from werkzeug.middleware.proxy_fix import ProxyFix
from werkzeug.utils import secure_filename
from flask import Flask, render_template, request, jsonify, send_file, abort
from weasyprint import HTML
from parser import list_projects, list_project_files, get_selected_sections, parse_markdown_file

app = Flask(__name__)
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_prefix=1)

PROJECTS_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'projects')
CSS_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                        'static', 'css', 'cheatsheet.css')

SAFE_NAME_RE = re.compile(r'^[a-zA-Z0-9_\-][a-zA-Z0-9_\- .]*$')


def safe_name(name):
    """Validate a project or file name. Aborts 400 on bad input."""
    if not name or '..' in name or not SAFE_NAME_RE.match(name):
        abort(400, 'Invalid name')
    return name


@app.route('/')
def index():
    """Main UI with project browser and customization panel."""
    return render_template('index.html')


@app.route('/api/projects')
def api_projects():
    """List all project folders."""
    return jsonify(list_projects(PROJECTS_DIR))


@app.route('/api/project/<name>/files')
def api_project_files(name):
    """List .md files with section headings for a project."""
    safe_name(name)
    return jsonify(list_project_files(PROJECTS_DIR, name))


@app.route('/api/project/<name>/download')
def api_download_project(name):
    """Download all .md files in a project as a zip."""
    safe_name(name)
    project_path = os.path.join(PROJECTS_DIR, name)
    if not os.path.isdir(project_path):
        abort(404, 'Project not found')

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:
        for fname in sorted(os.listdir(project_path)):
            if fname.endswith('.md'):
                zf.write(os.path.join(project_path, fname), fname)
    buf.seek(0)
    return send_file(
        buf,
        mimetype='application/zip',
        as_attachment=True,
        download_name=f'{name}.zip',
    )


ALLOWED_CONFIG_KEYS = {'theme', 'layout', 'columns', 'fontSize', 'orientation', 'pageBreak', 'fileOrder'}


@app.route('/api/project/<name>/config')
def api_get_config(name):
    """Return saved settings for a project."""
    safe_name(name)
    config_path = os.path.join(PROJECTS_DIR, name, 'config.json')
    if not os.path.isfile(config_path):
        return jsonify({})
    with open(config_path, 'r', encoding='utf-8') as f:
        return jsonify(json.load(f))


@app.route('/api/project/<name>/config', methods=['PUT'])
def api_put_config(name):
    """Save settings for a project."""
    safe_name(name)
    project_path = os.path.join(PROJECTS_DIR, name)
    if not os.path.isdir(project_path):
        abort(404, 'Project not found')
    data = request.get_json()
    config = {k: v for k, v in data.items() if k in ALLOWED_CONFIG_KEYS}
    config_path = os.path.join(project_path, 'config.json')
    with open(config_path, 'w', encoding='utf-8') as f:
        json.dump(config, f, indent=2)
    return jsonify(config)


@app.route('/api/project/<name>/file/<filename>')
def api_get_file(name, filename):
    """Return raw markdown content of a file."""
    safe_name(name)
    safe_name(filename)
    filepath = os.path.join(PROJECTS_DIR, name, filename)
    if not os.path.isfile(filepath):
        abort(404, 'File not found')
    with open(filepath, 'r', encoding='utf-8') as f:
        content = f.read()
    return jsonify({'filename': filename, 'content': content})


@app.route('/api/project/<name>/file/<filename>/rendered')
def api_get_file_rendered(name, filename):
    """Return parsed sections of a file (rendered HTML)."""
    safe_name(name)
    safe_name(filename)
    filepath = os.path.join(PROJECTS_DIR, name, filename)
    if not os.path.isfile(filepath):
        abort(404, 'File not found')
    parsed = parse_markdown_file(filepath)
    return jsonify(parsed)


@app.route('/api/project/<name>/file', methods=['POST'])
def api_create_file(name):
    """Create a new markdown file in a project."""
    safe_name(name)
    data = request.get_json()
    filename = safe_name(data.get('filename', ''))
    content = data.get('content', '')

    if not filename.endswith('.md'):
        filename += '.md'

    project_path = os.path.join(PROJECTS_DIR, name)
    if not os.path.isdir(project_path):
        abort(404, 'Project not found')

    filepath = os.path.join(project_path, filename)
    if os.path.exists(filepath):
        abort(409, 'File already exists')

    with open(filepath, 'w', encoding='utf-8') as f:
        f.write(content)

    return jsonify({'filename': filename}), 201


@app.route('/api/project/<name>/file/<filename>', methods=['PUT'])
def api_update_file(name, filename):
    """Update the content of an existing markdown file."""
    safe_name(name)
    safe_name(filename)
    data = request.get_json()
    content = data.get('content', '')

    filepath = os.path.join(PROJECTS_DIR, name, filename)
    if not os.path.isfile(filepath):
        abort(404, 'File not found')

    with open(filepath, 'w', encoding='utf-8') as f:
        f.write(content)

    return jsonify({'filename': filename, 'status': 'updated'})


@app.route('/api/project/<name>/file/<filename>', methods=['DELETE'])
def api_delete_file(name, filename):
    """Delete a markdown file from a project."""
    safe_name(name)
    safe_name(filename)
    filepath = os.path.join(PROJECTS_DIR, name, filename)
    if not os.path.isfile(filepath):
        abort(404, 'File not found')

    os.remove(filepath)
    return jsonify({'status': 'deleted'})


@app.route('/api/project/<name>/upload', methods=['POST'])
def api_upload_file(name):
    """Upload a markdown file to a project."""
    safe_name(name)
    project_path = os.path.join(PROJECTS_DIR, name)
    if not os.path.isdir(project_path):
        abort(404, 'Project not found')

    if 'file' not in request.files:
        abort(400, 'No file provided')

    f = request.files['file']
    if not f.filename or not f.filename.endswith('.md'):
        abort(400, 'Only .md files are allowed')

    filename = secure_filename(f.filename)
    filepath = os.path.join(project_path, filename)
    f.save(filepath)

    return jsonify({'filename': filename}), 201


@app.route('/api/project', methods=['POST'])
def api_create_project():
    """Create a new project folder."""
    data = request.get_json()
    name = safe_name(data.get('name', ''))

    project_path = os.path.join(PROJECTS_DIR, name)
    if os.path.exists(project_path):
        abort(409, 'Project already exists')

    os.makedirs(project_path)
    return jsonify({'name': name}), 201


@app.route('/api/project/<name>', methods=['DELETE'])
def api_delete_project(name):
    """Delete a project folder and all its files."""
    safe_name(name)
    project_path = os.path.join(PROJECTS_DIR, name)
    if not os.path.isdir(project_path):
        abort(404, 'Project not found')

    import shutil
    shutil.rmtree(project_path)
    return jsonify({'status': 'deleted'})


@app.route('/api/generate', methods=['POST'])
def api_generate():
    """Generate cheatsheet HTML from selected files/sections."""
    data = request.get_json()
    project = data.get('project', '')
    selections = data.get('selections', [])

    sections = get_selected_sections(PROJECTS_DIR, project, selections)

    return jsonify({
        'sections': sections,
    })


@app.route('/api/render-markdown', methods=['POST'])
def api_render_markdown():
    """Render raw markdown text to HTML."""
    import markdown as md_lib
    from markdown.extensions.tables import TableExtension
    from markdown.extensions.fenced_code import FencedCodeExtension
    data = request.get_json()
    content = data.get('content', '')
    converter = md_lib.Markdown(extensions=[
        TableExtension(),
        FencedCodeExtension(),
        'markdown.extensions.codehilite',
    ], extension_configs={
        'markdown.extensions.codehilite': {
            'css_class': 'highlight',
            'guess_lang': False,
        }
    })
    html = converter.convert(content)
    return jsonify({'html': html})


@app.route('/api/pdf', methods=['POST'])
def api_pdf():
    """Generate a PDF from selected sections and return as download."""
    data = request.get_json()
    project = data.get('project', '')
    selections = data.get('selections', [])
    theme = data.get('theme', 'colorful')
    layout = data.get('layout', 'compact')
    columns = data.get('columns', 3)
    font_size = data.get('fontSize', 9)
    orientation = data.get('orientation', 'portrait')
    page_break = data.get('pageBreak', False)

    sections = get_selected_sections(PROJECTS_DIR, project, selections)

    # Read cheatsheet CSS
    with open(CSS_PATH, 'r') as f:
        css = f.read()

    # Group sections by source_title
    groups = []
    current_group = None
    for sec in sections:
        if current_group is None or current_group['title'] != sec['source_title']:
            current_group = {'title': sec['source_title'], 'sections': []}
            groups.append(current_group)
        current_group['sections'].append(sec)

    # Build card HTML with source group headers
    use_group_wrap = (layout == 'sidebyside')
    cards_html = ''
    color_index = 0

    if use_group_wrap:
        # Sidebyside: everything inside one .cheatsheet-columns, groups wrapped
        cards_html += '<div class="cheatsheet-columns">'
        for gi, group in enumerate(groups):
            cards_html += '<div class="source-group">'
            cards_html += (
                f'<div class="source-group-header">'
                f'{escape(group["title"])}'
                f'</div>'
            )
            for sec in group['sections']:
                ci = color_index % 10
                cards_html += (
                    f'<div class="card" data-color-index="{ci}">'
                    f'<div class="card-header color-{ci}">{escape(sec["heading"])}</div>'
                    f'<div class="card-body">{sec["content_html"]}</div>'
                    f'</div>'
                )
                color_index += 1
            cards_html += '</div>'
        cards_html += '</div>'
    elif page_break:
        # Page-break mode: each group in own column container with page breaks
        for gi, group in enumerate(groups):
            pb_class = ' page-break-before' if gi > 0 else ''
            cards_html += f'<div class="cheatsheet-columns{pb_class}">'
            cards_html += (
                f'<div class="source-group-header">'
                f'{escape(group["title"])}'
                f'</div>'
            )
            for sec in group['sections']:
                ci = color_index % 10
                cards_html += (
                    f'<div class="card" data-color-index="{ci}">'
                    f'<div class="card-header color-{ci}">{escape(sec["heading"])}</div>'
                    f'<div class="card-body">{sec["content_html"]}</div>'
                    f'</div>'
                )
                color_index += 1
            cards_html += '</div>'
    else:
        # Normal compact/rows: single column container, dense multi-column flow
        # First header gets column-span:none to avoid WeasyPrint orphaning bug;
        # subsequent headers keep column-span:all for full-width separators
        cards_html += '<div class="cheatsheet-columns">'
        for gi, group in enumerate(groups):
            hdr_class = 'source-group-header first-header' if gi == 0 else 'source-group-header'
            cards_html += (
                f'<div class="{hdr_class}">'
                f'{escape(group["title"])}'
                f'</div>'
            )
            for sec in group['sections']:
                ci = color_index % 10
                cards_html += (
                    f'<div class="card" data-color-index="{ci}">'
                    f'<div class="card-header color-{ci}">{escape(sec["heading"])}</div>'
                    f'<div class="card-body">{sec["content_html"]}</div>'
                    f'</div>'
                )
                color_index += 1
        cards_html += '</div>'

    size = 'A4 landscape' if orientation == 'landscape' else 'A4'
    layout_class = f' layout-{escape(layout)}'

    # WeasyPrint PDF overrides
    # column-span:all orphans the first header from content in WeasyPrint,
    # so only the first header gets column-span:none; the rest keep spanning
    pdf_extra_css = '''
.cheatsheet-columns {
    overflow: visible;
    column-fill: auto;
}
.first-header {
    column-span: none;
}
'''
    if page_break:
        pdf_extra_css += '''
.page-break-before {
    break-before: page;
    page-break-before: always;
}
'''
    if layout == 'sidebyside':
        col_pct = 100.0 / max(int(columns), 1)
        pdf_extra_css += f'''
/* WeasyPrint flexbox fallback for sidebyside */
.layout-sidebyside .cheatsheet-columns {{
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: flex-start;
}}
.layout-sidebyside .source-group {{
    width: calc({col_pct:.2f}% - 6px);
    min-width: 0;
    flex-shrink: 0;
}}
'''

    # Wrap content: sidebyside already has its own container, compact/rows don't
    inner_html = cards_html if use_group_wrap else cards_html

    html_str = f'''<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
@page {{ size: {size}; margin: 8mm; }}
{css}
{pdf_extra_css}
.cheatsheet-root {{
    --col-count: {int(columns)};
    font-size: {float(font_size)}pt;
}}
</style>
</head>
<body>
<div class="cheatsheet-root theme-{escape(theme)}{layout_class}">
{cards_html}
</div>
</body>
</html>'''

    pdf_bytes = HTML(string=html_str).write_pdf()
    return send_file(
        io.BytesIO(pdf_bytes),
        mimetype='application/pdf',
        as_attachment=True,
        download_name=f'{project}.pdf',
    )


if __name__ == '__main__':
    app.run(debug=True, port=5000)
