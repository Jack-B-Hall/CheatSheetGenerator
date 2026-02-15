"""Markdown parser that converts .md files into structured cheatsheet data."""

import os
import re
import markdown
from markdown.extensions.tables import TableExtension
from markdown.extensions.fenced_code import FencedCodeExtension


# Pattern to strip citation references like 【165309966385936†L465-L522】
CITATION_RE = re.compile(r'【[^】]*】')


def strip_citations(text):
    """Remove citation reference markers from text."""
    return CITATION_RE.sub('', text)


def parse_markdown_file(filepath):
    """Parse a single markdown file into structured cheatsheet data.

    Returns:
        {
            "filename": str,
            "title": str,
            "description": str,
            "sections": [
                {
                    "heading": str,
                    "content_html": str
                }
            ]
        }
    """
    with open(filepath, 'r', encoding='utf-8') as f:
        raw = f.read()

    raw = strip_citations(raw)
    lines = raw.split('\n')

    title = os.path.splitext(os.path.basename(filepath))[0].replace('_', ' ').title()
    description = ''
    sections = []

    current_section = None
    current_lines = []
    in_preamble = True

    for line in lines:
        # H1 = title
        if line.startswith('# ') and not line.startswith('## '):
            title = line[2:].strip()
            in_preamble = True
            continue

        # H2 = new section
        if line.startswith('## '):
            # Save previous section
            if current_section is not None:
                current_section['content_html'] = _render_block(current_lines)
                sections.append(current_section)
            elif in_preamble and current_lines:
                description = ' '.join(l.strip() for l in current_lines if l.strip())

            current_section = {'heading': line[3:].strip(), 'content_html': ''}
            current_lines = []
            in_preamble = False
            continue

        current_lines.append(line)

    # Save last section
    if current_section is not None:
        current_section['content_html'] = _render_block(current_lines)
        sections.append(current_section)
    elif in_preamble and current_lines:
        description = ' '.join(l.strip() for l in current_lines if l.strip())

    return {
        'filename': os.path.basename(filepath),
        'title': title,
        'description': description,
        'sections': sections,
    }


def _render_block(lines):
    """Render a list of markdown lines to HTML."""
    text = '\n'.join(lines).strip()
    if not text:
        return ''

    md = markdown.Markdown(extensions=[
        TableExtension(),
        FencedCodeExtension(),
        'markdown.extensions.codehilite',
    ], extension_configs={
        'markdown.extensions.codehilite': {
            'css_class': 'highlight',
            'guess_lang': False,
        }
    })
    return md.convert(text)


def list_projects(projects_dir):
    """Return list of project folder names."""
    if not os.path.isdir(projects_dir):
        return []
    return sorted([
        d for d in os.listdir(projects_dir)
        if os.path.isdir(os.path.join(projects_dir, d))
    ])


def list_project_files(projects_dir, project_name):
    """Return list of .md files with their parsed section headings.

    Returns:
        [
            {
                "filename": str,
                "title": str,
                "description": str,
                "sections": [str, ...]   # just heading names
            }
        ]
    """
    project_path = os.path.join(projects_dir, project_name)
    if not os.path.isdir(project_path):
        return []

    results = []
    for fname in sorted(os.listdir(project_path)):
        if not fname.endswith('.md'):
            continue
        filepath = os.path.join(project_path, fname)
        parsed = parse_markdown_file(filepath)
        results.append({
            'filename': parsed['filename'],
            'title': parsed['title'],
            'description': parsed['description'],
            'sections': [s['heading'] for s in parsed['sections']],
        })
    return results


def get_selected_sections(projects_dir, project_name, selections):
    """Get full parsed sections for selected files/sections.

    Args:
        selections: list of {"filename": str, "sections": [str] or None}
            If sections is None or empty, include all sections from that file.

    Returns:
        list of {"title": str, "heading": str, "content_html": str}
    """
    project_path = os.path.join(projects_dir, project_name)
    results = []

    for sel in selections:
        filepath = os.path.join(project_path, sel['filename'])
        if not os.path.isfile(filepath):
            continue

        parsed = parse_markdown_file(filepath)
        wanted = sel.get('sections')

        if wanted:
            # Respect the order specified by the client
            section_map = {s['heading']: s for s in parsed['sections']}
            for heading in wanted:
                if heading in section_map:
                    section = section_map[heading]
                    results.append({
                        'source_title': parsed['title'],
                        'heading': section['heading'],
                        'content_html': section['content_html'],
                    })
        else:
            for section in parsed['sections']:
                results.append({
                    'source_title': parsed['title'],
                    'heading': section['heading'],
                    'content_html': section['content_html'],
                })

    return results
