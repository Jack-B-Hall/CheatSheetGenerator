# Cheatsheet Generator

A Flask web application that converts Markdown files into dense, printable cheatsheet pages with customisable themes, layouts, and PDF export via WeasyPrint.

## Screenshots

### Cheatsheet Preview
Dense multi-column card layout with colour-coded section headers and full-width file group separators.

![Cheatsheet Preview](docs/CheatSheet.png)

### File Viewer
Rendered Markdown view showing tables, bold key terms, and structured clinical content.

![File Viewer](docs/MDFile.png)

### File Editor with Diff
Built-in editor with raw/preview/diff modes highlighting changes before saving.

![Diff Editor](docs/Diff.png)

## Features

- **Project management** - Create, upload, and organise Markdown files into project folders
- **Live preview** - Real-time cheatsheet preview in the browser as you select files and sections
- **Section-level control** - Select/deselect individual H2 sections from each file
- **Drag-and-drop reordering** - Reorder files and sections by dragging in the sidebar
- **5 colour themes** - Colorful, Medical Blue, Pastel, Monochrome, Dark
- **3 layout modes** - Compact (multi-column flow), Side by Side (one column per file), Rows (single column)
- **PDF export** - High-quality PDF generation via WeasyPrint with configurable columns, font size, and orientation
- **Page-per-section mode** - Optional page breaks between each Markdown file's content
- **File editor** - Built-in Markdown editor with raw/preview/diff modes
- **Config persistence** - Theme, layout, column count, font size, orientation, page break, and file order are saved per project
- **Drag-and-drop upload** - Drop `.md` files onto the app to upload them

## Architecture

```
app.py              Flask server with REST API and PDF generation
parser.py           Markdown parser (H1=title, H2=sections, strips citation refs)
templates/
  index.html        Main single-page UI
static/
  css/
    main.css        Application UI styles
    cheatsheet.css  Cheatsheet layout, 5 themes, print styles
  js/
    app.js          Vanilla JS frontend (project browser, preview, editor, drag-drop)
projects/           Markdown content organised by project folder
  <project>/
    *.md            Markdown files (H1 for title, H2 for sections)
    config.json     Saved project settings (theme, layout, file order, etc.)
```

## Markdown Format

Files use a simple convention:

```markdown
# Document Title

## Section Heading
Content here - supports **bold**, tables, bullet lists, code blocks.

## Another Section
More content...
```

- `# H1` - Document title (one per file)
- `## H2` - Section headings (each becomes a card in the cheatsheet)
- Citation references like `【...】` are automatically stripped

## API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/` | Main UI |
| GET | `/api/projects` | List all projects |
| POST | `/api/project` | Create a new project |
| DELETE | `/api/project/<name>` | Delete a project |
| GET | `/api/project/<name>/files` | List files with section headings |
| GET | `/api/project/<name>/config` | Get saved project settings |
| PUT | `/api/project/<name>/config` | Save project settings |
| GET | `/api/project/<name>/download` | Download all `.md` files as zip |
| GET | `/api/project/<name>/file/<filename>` | Get raw Markdown content |
| GET | `/api/project/<name>/file/<filename>/rendered` | Get parsed HTML sections |
| POST | `/api/project/<name>/file` | Create a new file |
| PUT | `/api/project/<name>/file/<filename>` | Update file content |
| DELETE | `/api/project/<name>/file/<filename>` | Delete a file |
| POST | `/api/project/<name>/upload` | Upload a `.md` file |
| POST | `/api/generate` | Generate cheatsheet HTML from selections |
| POST | `/api/render-markdown` | Render raw Markdown to HTML |
| POST | `/api/pdf` | Generate and download PDF |

## Setup

### Requirements

- Python 3.10+
- System libraries for WeasyPrint (Pango, Cairo, GDK-Pixbuf)

### Local Development

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
python app.py
```

The app runs at `http://localhost:5000`.

## Dependencies

| Package | Purpose |
|---------|---------|
| Flask | Web framework |
| Markdown | Markdown to HTML conversion |
| Pygments | Syntax highlighting for code blocks |
| WeasyPrint | HTML/CSS to PDF rendering |

## PDF Generation Notes

The PDF engine (WeasyPrint) uses CSS multi-column layout for compact card flow across pages. A known WeasyPrint limitation with `column-span: all` can cause headers to be orphaned from their content on page boundaries. The app works around this by disabling column spanning on the first file group header in compact mode, while keeping full-width spanning headers for subsequent groups.

In page-per-section mode, each Markdown file gets its own page(s) with cards flowing in balanced multi-column layout.
