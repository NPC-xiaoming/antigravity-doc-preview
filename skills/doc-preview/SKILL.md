---
name: doc-preview
description: Preview Word (.docx/.doc/.rtf), Excel (.xlsx/.xls/.csv), PowerPoint (.pptx/.ppt), PDF, images, and Markdown/text files directly in Antigravity's side pane, or browse a workspace directory.
---

# Doc Preview

When the user asks to preview, view, or open a local document (Word, Excel, PowerPoint, PDF, image, or Markdown/text) in the Antigravity side pane, call the `preview_document` tool from the `doc-preview` MCP server.

## Usage

1. **Preview a specific file**: Pass its absolute path:
   ```json
   { "path": "/absolute/path/to/file.docx" }
   ```
   Supported formats:
   - **Word**: `.docx`, `.doc`, `.rtf`
   - **Excel / Spreadsheets**: `.xlsx`, `.xls`, `.xlsm`, `.csv`, `.tsv`, `.ods`
   - **PowerPoint**: `.pptx`, `.ppt` (`.pptx` renders full slides & speaker notes; `.ppt` shows a cover thumbnail on macOS or converts via LibreOffice)
   - **PDF**: `.pdf`
   - **Images**: `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.bmp`, `.ico`, `.avif`, `.heic`, `.tiff`
   - **Markdown / Text**: `.md`, `.markdown`, `.txt`, `.json`, `.xml`, `.yaml`, `.yml`, `.log`

2. **Open the built-in file browser**: Pass `{}` (or a directory path) to open the directory explorer inside the side pane, where users can switch folders, filter formats, or drag-and-drop local files.
