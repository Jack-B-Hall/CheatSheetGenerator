/* ===== Cheatsheet Generator - Frontend Logic ===== */

(function () {
    'use strict';

    // Base URL prefix (set by template, empty when served at root)
    const BASE = (window.__BASE_URL || '').replace(/\/+$/, '');

    // State
    let currentProject = null;
    let filesData = [];  // parsed file listing from API
    let generatedData = null;  // last generated cheatsheet data
    let contentMode = 'placeholder';  // 'placeholder' | 'view' | 'edit' | 'preview'
    let activeFile = null;  // {filename, title} of file being viewed/edited
    let editorDirty = false;

    // DOM refs
    const projectList = document.getElementById('project-list');
    const fileTree = document.getElementById('file-tree');
    const themeSelect = document.getElementById('theme-select');
    const layoutSelect = document.getElementById('layout-select');
    const columnsSelect = document.getElementById('columns-select');
    const fontSizeSlider = document.getElementById('font-size');
    const fontSizeDisplay = document.getElementById('font-size-display');
    const orientationSelect = document.getElementById('orientation-select');
    const pageBreakToggle = document.getElementById('page-break-toggle');
    const btnDownload = document.getElementById('btn-download');
    const btnSelectAll = document.getElementById('btn-select-all');
    const btnDeselectAll = document.getElementById('btn-deselect-all');
    const preview = document.getElementById('cheatsheet-preview');
    const fileActions = document.getElementById('file-actions');
    const fileUploadInput = document.getElementById('file-upload-input');

    // Panels
    const panelPlaceholder = document.getElementById('panel-placeholder');
    const panelView = document.getElementById('panel-view');
    const panelEdit = document.getElementById('panel-edit');
    const panelPreview = document.getElementById('panel-preview');

    // Viewer
    const viewerTitle = document.getElementById('viewer-title');
    const viewerBody = document.getElementById('viewer-body');
    const btnEditFile = document.getElementById('btn-edit-file');
    const btnCloseViewer = document.getElementById('btn-close-viewer');

    // Editor
    const editorFilename = document.getElementById('editor-filename');
    const editorTextarea = document.getElementById('editor-textarea');
    const editorPreview = document.getElementById('editor-preview');
    const editorDiffView = document.getElementById('editor-diff');
    const btnSaveFile = document.getElementById('btn-save-file');
    const btnCancelEdit = document.getElementById('btn-cancel-edit');
    const modeTabs = document.querySelectorAll('.mode-tab');
    let editorMode = 'raw';  // 'raw' | 'preview' | 'diff'
    let originalContent = '';

    // --- Init ---
    loadProjects();

    // --- Event listeners ---
    btnDownload.addEventListener('click', downloadPdf);
    btnSelectAll.addEventListener('click', () => { toggleAll(true); scheduleGenerate(); });
    btnDeselectAll.addEventListener('click', () => { toggleAll(false); scheduleGenerate(); });
    fontSizeSlider.addEventListener('input', () => {
        fontSizeDisplay.textContent = fontSizeSlider.value + 'pt';
        updatePreviewStyles();
        scheduleSaveConfig();
    });
    themeSelect.addEventListener('change', () => { updatePreviewStyles(); scheduleSaveConfig(); });
    layoutSelect.addEventListener('change', () => { updatePreviewStyles(); scheduleSaveConfig(); });
    columnsSelect.addEventListener('change', () => { updatePreviewStyles(); scheduleSaveConfig(); });
    orientationSelect.addEventListener('change', () => { updatePreviewStyles(); scheduleSaveConfig(); });
    pageBreakToggle.addEventListener('change', () => { updatePreviewStyles(); scheduleSaveConfig(); });

    // New project
    document.getElementById('btn-new-project').addEventListener('click', createProject);

    // New file / Upload
    document.getElementById('btn-new-file').addEventListener('click', createNewFile);
    document.getElementById('btn-upload-file').addEventListener('click', () => fileUploadInput.click());
    document.getElementById('btn-download-files').addEventListener('click', () => {
        if (currentProject) {
            window.location.href = BASE + '/api/project/' + encodeURIComponent(currentProject) + '/download';
        }
    });
    fileUploadInput.addEventListener('change', () => {
        if (fileUploadInput.files.length > 0) {
            uploadFiles(Array.from(fileUploadInput.files));
            fileUploadInput.value = '';
        }
    });

    // Drag & drop
    const dropOverlay = document.getElementById('drop-overlay');
    let dragCounter = 0;

    document.addEventListener('dragenter', (e) => {
        e.preventDefault();
        // Skip upload overlay when reordering sidebar items
        if (e.dataTransfer.types.includes('Files')) {
            dragCounter++;
            if (currentProject && dragCounter === 1) {
                dropOverlay.classList.add('visible');
            }
        }
    });

    document.addEventListener('dragleave', (e) => {
        e.preventDefault();
        dragCounter--;
        if (dragCounter <= 0) {
            dragCounter = 0;
            dropOverlay.classList.remove('visible');
        }
    });

    document.addEventListener('dragover', (e) => {
        if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
        }
    });

    document.addEventListener('drop', (e) => {
        e.preventDefault();
        dragCounter = 0;
        dropOverlay.classList.remove('visible');
        if (!currentProject) return;

        const files = Array.from(e.dataTransfer.files).filter(f => f.name.endsWith('.md'));
        if (files.length > 0) {
            uploadFiles(files);
        }
    });

    // Viewer buttons
    btnEditFile.addEventListener('click', () => {
        if (activeFile) editFile(activeFile.filename);
    });
    btnCloseViewer.addEventListener('click', () => setContentMode('placeholder'));

    // Editor buttons
    btnSaveFile.addEventListener('click', saveFile);
    btnCancelEdit.addEventListener('click', () => {
        if (editorDirty && !confirm('Discard unsaved changes?')) return;
        editorDirty = false;
        setEditorMode('raw');
        if (activeFile) {
            viewFile(activeFile.filename);
        } else {
            setContentMode('placeholder');
        }
    });

    // Track dirty state
    editorTextarea.addEventListener('input', () => { editorDirty = true; });

    // Warn on navigation with unsaved changes
    window.addEventListener('beforeunload', (e) => {
        if (editorDirty) {
            e.preventDefault();
            e.returnValue = '';
        }
    });

    // --- Editor mode tabs ---
    modeTabs.forEach(tab => {
        tab.addEventListener('click', () => setEditorMode(tab.dataset.mode));
    });

    function setEditorMode(mode) {
        editorMode = mode;
        modeTabs.forEach(t => t.classList.toggle('active', t.dataset.mode === mode));
        editorTextarea.style.display = mode === 'raw' ? '' : 'none';
        editorPreview.style.display = mode === 'preview' ? '' : 'none';
        editorDiffView.style.display = mode === 'diff' ? '' : 'none';

        if (mode === 'preview') renderEditorPreview();
        if (mode === 'diff') renderEditorDiff();
    }

    async function renderEditorPreview() {
        editorPreview.innerHTML = '<p style="color:var(--text-secondary)">Rendering...</p>';
        try {
            const resp = await fetch(BASE + '/api/render-markdown', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content: editorTextarea.value }),
            });
            const data = await resp.json();
            editorPreview.innerHTML = data.html;
        } catch (e) {
            editorPreview.innerHTML = '<p style="color:#e74c3c">Failed to render preview.</p>';
        }
    }

    function renderEditorDiff() {
        const oldLines = originalContent.split('\n');
        const newLines = editorTextarea.value.split('\n');
        const diff = computeDiff(oldLines, newLines);

        if (diff.every(d => d.type === 'same')) {
            editorDiffView.innerHTML = '<div class="diff-empty">No changes</div>';
            return;
        }

        let html = '';
        diff.forEach(d => {
            const prefix = d.type === 'add' ? '+' : d.type === 'remove' ? '\u2212' : ' ';
            const cls = 'diff-' + d.type;
            const text = d.text || '';
            html += '<div class="diff-line ' + cls + '">'
                + '<span class="diff-gutter">' + prefix + '</span>'
                + escapeHtml(text)
                + '</div>';
        });
        editorDiffView.innerHTML = html;
    }

    function computeDiff(oldLines, newLines) {
        const m = oldLines.length;
        const n = newLines.length;

        // LCS table
        const dp = [];
        for (let i = 0; i <= m; i++) {
            dp[i] = new Uint16Array(n + 1);
        }
        for (let i = 1; i <= m; i++) {
            for (let j = 1; j <= n; j++) {
                if (oldLines[i - 1] === newLines[j - 1]) {
                    dp[i][j] = dp[i - 1][j - 1] + 1;
                } else {
                    dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
                }
            }
        }

        // Backtrack
        const result = [];
        let i = m, j = n;
        while (i > 0 || j > 0) {
            if (i > 0 && j > 0 && oldLines[i - 1] === newLines[j - 1]) {
                result.push({ type: 'same', text: oldLines[i - 1] });
                i--; j--;
            } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
                result.push({ type: 'add', text: newLines[j - 1] });
                j--;
            } else {
                result.push({ type: 'remove', text: oldLines[i - 1] });
                i--;
            }
        }
        return result.reverse();
    }

    // Guard: confirm before leaving editor with unsaved changes
    function confirmLeaveEditor() {
        if (contentMode === 'edit' && editorDirty) {
            return confirm('You have unsaved changes. Discard them?');
        }
        return true;
    }

    // --- Panel switching ---
    function setContentMode(mode) {
        contentMode = mode;
        panelPlaceholder.classList.toggle('active', mode === 'placeholder');
        panelView.classList.toggle('active', mode === 'view');
        panelEdit.classList.toggle('active', mode === 'edit');
        panelPreview.classList.toggle('active', mode === 'preview');

        if (mode !== 'view' && mode !== 'edit') {
            highlightActiveFile(null);
        }
    }

    // --- API calls ---
    async function loadProjects() {
        const resp = await fetch(BASE + '/api/projects');
        const projects = await resp.json();
        projectList.innerHTML = '';
        projects.forEach(name => {
            const li = document.createElement('li');
            li.addEventListener('click', () => selectProject(name));

            const nameSpan = document.createElement('span');
            nameSpan.className = 'project-name';
            nameSpan.textContent = name;
            li.appendChild(nameSpan);

            const delBtn = document.createElement('button');
            delBtn.className = 'btn-delete-project';
            delBtn.title = 'Delete project';
            delBtn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
            delBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                deleteProject(name);
            });
            li.appendChild(delBtn);

            projectList.appendChild(li);
        });
    }

    async function selectProject(name) {
        if (!confirmLeaveEditor()) return;
        currentProject = name;
        // Update active class
        projectList.querySelectorAll('li').forEach(li => {
            const nameEl = li.querySelector('.project-name');
            li.classList.toggle('active', nameEl && nameEl.textContent === name);
        });

        // Show file actions
        fileActions.style.display = 'flex';

        await loadConfig(name);
        await refreshFileTree();

        // Auto-generate if there are files with sections
        if (filesData.length > 0) {
            generate();
        } else {
            setContentMode('placeholder');
        }
    }

    async function refreshFileTree() {
        const resp = await fetch(BASE + '/api/project/' + encodeURIComponent(currentProject) + '/files');
        filesData = await resp.json();

        // Apply saved file/section order from config
        if (savedFileOrder && savedFileOrder.length > 0) {
            const orderMap = {};
            savedFileOrder.forEach((o, i) => { orderMap[o.filename] = i; });
            const sectionOrderMap = {};
            savedFileOrder.forEach(o => {
                if (o.sections) sectionOrderMap[o.filename] = o.sections;
            });

            // Sort files by saved order (unsaved files go to end)
            filesData.sort((a, b) => {
                const ai = orderMap[a.filename] !== undefined ? orderMap[a.filename] : 9999;
                const bi = orderMap[b.filename] !== undefined ? orderMap[b.filename] : 9999;
                return ai - bi;
            });

            // Reorder sections within each file
            filesData.forEach(file => {
                const savedSections = sectionOrderMap[file.filename];
                if (savedSections && savedSections.length > 0) {
                    const secSet = new Set(file.sections);
                    const reordered = [];
                    savedSections.forEach(s => {
                        if (secSet.has(s)) {
                            reordered.push(s);
                            secSet.delete(s);
                        }
                    });
                    // Append any new sections not in saved order
                    secSet.forEach(s => reordered.push(s));
                    file.sections = reordered;
                }
            });

            savedFileOrder = null;
        }

        renderFileTree();
    }

    function renderFileTree() {
        fileTree.innerHTML = '';

        filesData.forEach(file => {
            const group = document.createElement('div');
            group.className = 'file-group';
            group.draggable = true;
            group.dataset.filename = file.filename;

            // File header
            const header = document.createElement('div');
            header.className = 'file-group-header';
            if (activeFile && activeFile.filename === file.filename) {
                header.classList.add('file-active');
            }

            // Drag handle
            const dragHandle = document.createElement('span');
            dragHandle.className = 'drag-handle';
            dragHandle.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><circle cx="9" cy="5" r="2"/><circle cx="15" cy="5" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="9" cy="19" r="2"/><circle cx="15" cy="19" r="2"/></svg>';
            dragHandle.addEventListener('mousedown', () => { group.draggable = true; });
            header.appendChild(dragHandle);

            // Checkbox
            const fileCb = document.createElement('input');
            fileCb.type = 'checkbox';
            fileCb.checked = true;
            fileCb.dataset.filename = file.filename;
            fileCb.addEventListener('change', () => {
                group.querySelectorAll('.section-cb').forEach(cb => {
                    cb.checked = fileCb.checked;
                });
                scheduleGenerate();
            });
            fileCb.addEventListener('click', (e) => e.stopPropagation());
            header.appendChild(fileCb);

            // Clickable title
            const titleSpan = document.createElement('span');
            titleSpan.className = 'file-title-link';
            titleSpan.textContent = file.title;
            titleSpan.addEventListener('click', (e) => {
                e.stopPropagation();
                viewFile(file.filename);
            });
            header.appendChild(titleSpan);

            // Delete button
            const delBtn = document.createElement('button');
            delBtn.className = 'btn-delete-file';
            delBtn.title = 'Delete file';
            delBtn.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>';
            delBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                deleteFile(file.filename);
            });
            header.appendChild(delBtn);

            group.appendChild(header);

            // Section list
            if (file.sections.length > 0) {
                const ul = document.createElement('ul');
                ul.className = 'section-list';
                file.sections.forEach(sec => {
                    const li = document.createElement('li');
                    li.draggable = true;
                    li.dataset.filename = file.filename;
                    li.dataset.section = sec;
                    const cb = document.createElement('input');
                    cb.type = 'checkbox';
                    cb.checked = true;
                    cb.className = 'section-cb';
                    cb.dataset.filename = file.filename;
                    cb.dataset.section = sec;
                    cb.addEventListener('change', () => {
                        const allSections = group.querySelectorAll('.section-cb');
                        const anyChecked = Array.from(allSections).some(c => c.checked);
                        fileCb.checked = anyChecked;
                        fileCb.indeterminate = anyChecked && !Array.from(allSections).every(c => c.checked);
                        scheduleGenerate();
                    });
                    li.appendChild(cb);
                    li.appendChild(document.createTextNode(sec));
                    ul.appendChild(li);
                });
                group.appendChild(ul);
            }

            fileTree.appendChild(group);
        });

        initDragReorder();
    }

    // --- Drag-and-drop reordering ---
    let dragEl = null;
    let dragType = null; // 'group' or 'section'

    function initDragReorder() {
        // File group drag
        fileTree.querySelectorAll('.file-group').forEach(group => {
            group.addEventListener('dragstart', (e) => {
                // Only allow drag from handle area (header)
                if (!e.target.classList.contains('file-group')) return;
                dragEl = group;
                dragType = 'group';
                group.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', '');
            });
            group.addEventListener('dragend', () => {
                if (dragEl) dragEl.classList.remove('dragging');
                fileTree.querySelectorAll('.drag-over').forEach(el => el.classList.remove('drag-over'));
                dragEl = null;
                dragType = null;
            });
            group.addEventListener('dragover', (e) => {
                if (dragType !== 'group' || dragEl === group) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'move';
                const rect = group.getBoundingClientRect();
                const mid = rect.top + rect.height / 2;
                group.classList.remove('drag-over-above', 'drag-over-below');
                group.classList.add(e.clientY < mid ? 'drag-over-above' : 'drag-over-below');
            });
            group.addEventListener('dragleave', () => {
                group.classList.remove('drag-over-above', 'drag-over-below');
            });
            group.addEventListener('drop', (e) => {
                e.preventDefault();
                if (dragType !== 'group' || dragEl === group) return;
                group.classList.remove('drag-over-above', 'drag-over-below');
                const rect = group.getBoundingClientRect();
                const mid = rect.top + rect.height / 2;
                if (e.clientY < mid) {
                    fileTree.insertBefore(dragEl, group);
                } else {
                    fileTree.insertBefore(dragEl, group.nextSibling);
                }
                syncFilesDataFromDom();
                scheduleGenerate();
                scheduleSaveConfig();
            });
        });

        // Section drag within a file group
        fileTree.querySelectorAll('.section-list li').forEach(li => {
            li.addEventListener('dragstart', (e) => {
                e.stopPropagation();
                dragEl = li;
                dragType = 'section';
                li.classList.add('dragging');
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', '');
            });
            li.addEventListener('dragend', () => {
                if (dragEl) dragEl.classList.remove('dragging');
                fileTree.querySelectorAll('.drag-over-above, .drag-over-below').forEach(el => {
                    el.classList.remove('drag-over-above', 'drag-over-below');
                });
                dragEl = null;
                dragType = null;
            });
            li.addEventListener('dragover', (e) => {
                if (dragType !== 'section' || dragEl === li) return;
                // Only allow reorder within same file group
                if (dragEl.dataset.filename !== li.dataset.filename) return;
                e.preventDefault();
                e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
                const rect = li.getBoundingClientRect();
                const mid = rect.top + rect.height / 2;
                li.classList.remove('drag-over-above', 'drag-over-below');
                li.classList.add(e.clientY < mid ? 'drag-over-above' : 'drag-over-below');
            });
            li.addEventListener('dragleave', () => {
                li.classList.remove('drag-over-above', 'drag-over-below');
            });
            li.addEventListener('drop', (e) => {
                e.preventDefault();
                e.stopPropagation();
                if (dragType !== 'section' || dragEl === li) return;
                if (dragEl.dataset.filename !== li.dataset.filename) return;
                li.classList.remove('drag-over-above', 'drag-over-below');
                const rect = li.getBoundingClientRect();
                const mid = rect.top + rect.height / 2;
                const ul = li.parentNode;
                if (e.clientY < mid) {
                    ul.insertBefore(dragEl, li);
                } else {
                    ul.insertBefore(dragEl, li.nextSibling);
                }
                syncFilesDataFromDom();
                scheduleGenerate();
                scheduleSaveConfig();
            });
        });
    }

    // Rebuild filesData order from current DOM state
    function syncFilesDataFromDom() {
        const newData = [];
        fileTree.querySelectorAll('.file-group').forEach(group => {
            const fn = group.dataset.filename;
            const orig = filesData.find(f => f.filename === fn);
            if (!orig) return;
            const sections = [];
            group.querySelectorAll('.section-list li').forEach(li => {
                sections.push(li.dataset.section);
            });
            newData.push({ ...orig, sections: sections });
        });
        filesData = newData;
    }

    function highlightActiveFile(filename) {
        fileTree.querySelectorAll('.file-group-header').forEach(h => {
            h.classList.toggle('file-active', filename && h.querySelector('.file-title-link') && h.querySelector('.file-title-link').textContent === getTitleForFilename(filename));
        });
    }

    function getTitleForFilename(filename) {
        const file = filesData.find(f => f.filename === filename);
        return file ? file.title : filename;
    }

    // --- File operations ---
    async function viewFile(filename) {
        if (!confirmLeaveEditor()) return;
        const resp = await fetch(BASE + '/api/project/' + encodeURIComponent(currentProject) + '/file/' + encodeURIComponent(filename) + '/rendered');
        if (!resp.ok) {
            alert('Failed to load file');
            return;
        }
        const data = await resp.json();
        activeFile = { filename: data.filename, title: data.title };

        viewerTitle.textContent = data.title;

        // Build rendered HTML from sections
        let html = '';
        data.sections.forEach(sec => {
            html += '<h2>' + escapeHtml(sec.heading) + '</h2>';
            html += sec.content_html;
        });
        if (!html) {
            html = '<p style="color:var(--text-secondary)">This file has no sections.</p>';
        }
        viewerBody.innerHTML = html;

        setContentMode('view');
        highlightActiveFile(filename);
    }

    async function editFile(filename) {
        const resp = await fetch(BASE + '/api/project/' + encodeURIComponent(currentProject) + '/file/' + encodeURIComponent(filename));
        if (!resp.ok) {
            alert('Failed to load file');
            return;
        }
        const data = await resp.json();
        activeFile = { filename: data.filename, title: getTitleForFilename(data.filename) };

        editorFilename.textContent = data.filename;
        editorTextarea.value = data.content;
        originalContent = data.content;
        editorDirty = false;
        setEditorMode('raw');

        setContentMode('edit');
        highlightActiveFile(filename);
        editorTextarea.focus();
    }

    async function saveFile() {
        if (!activeFile || !currentProject) return;

        btnSaveFile.disabled = true;
        try {
            const resp = await fetch(BASE + '/api/project/' + encodeURIComponent(currentProject) + '/file/' + encodeURIComponent(activeFile.filename), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ content: editorTextarea.value }),
            });
            if (!resp.ok) throw new Error('Save failed');

            editorDirty = false;
            originalContent = editorTextarea.value;
            await refreshFileTree();
            viewFile(activeFile.filename);
        } catch (e) {
            alert('Error saving file: ' + e.message);
        } finally {
            btnSaveFile.disabled = false;
        }
    }

    async function createNewFile() {
        if (!currentProject) return;
        const name = prompt('New file name (without .md):');
        if (!name || !name.trim()) return;

        const filename = name.trim().endsWith('.md') ? name.trim() : name.trim() + '.md';
        const template = '# ' + name.trim().replace(/\.md$/, '') + '\n\n## Section 1\n\nContent here.\n';

        try {
            const resp = await fetch(BASE + '/api/project/' + encodeURIComponent(currentProject) + '/file', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ filename: filename, content: template }),
            });
            if (!resp.ok) {
                const err = await resp.json().catch(() => ({}));
                throw new Error(err.message || 'Create failed');
            }

            await refreshFileTree();
            editFile(filename);
        } catch (e) {
            alert('Error creating file: ' + e.message);
        }
    }

    async function uploadFiles(files) {
        if (!currentProject || files.length === 0) return;

        const errors = [];
        for (const file of files) {
            const formData = new FormData();
            formData.append('file', file);
            try {
                const resp = await fetch(BASE + '/api/project/' + encodeURIComponent(currentProject) + '/upload', {
                    method: 'POST',
                    body: formData,
                });
                if (!resp.ok) errors.push(file.name);
            } catch (e) {
                errors.push(file.name);
            }
        }

        await refreshFileTree();
        if (errors.length > 0) {
            alert('Failed to upload: ' + errors.join(', '));
        }
        if (filesData.length > 0) generate();
    }

    async function deleteFile(filename) {
        if (!confirm('Delete "' + filename + '"? This cannot be undone.')) return;

        try {
            const resp = await fetch(BASE + '/api/project/' + encodeURIComponent(currentProject) + '/file/' + encodeURIComponent(filename), {
                method: 'DELETE',
            });
            if (!resp.ok) throw new Error('Delete failed');

            // If we're viewing/editing this file, go back to placeholder
            if (activeFile && activeFile.filename === filename) {
                activeFile = null;
                editorDirty = false;
                setContentMode('placeholder');
            }
            await refreshFileTree();
        } catch (e) {
            alert('Error deleting file: ' + e.message);
        }
    }

    async function createProject() {
        const name = prompt('New project name:');
        if (!name || !name.trim()) return;

        try {
            const resp = await fetch(BASE + '/api/project', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ name: name.trim() }),
            });
            if (!resp.ok) {
                const err = await resp.json().catch(() => ({}));
                throw new Error(err.message || 'Create failed');
            }

            await loadProjects();
            selectProject(name.trim());
        } catch (e) {
            alert('Error creating project: ' + e.message);
        }
    }

    async function deleteProject(name) {
        if (!confirm('Delete project "' + name + '" and all its files? This cannot be undone.')) return;

        try {
            const resp = await fetch(BASE + '/api/project/' + encodeURIComponent(name), {
                method: 'DELETE',
            });
            if (!resp.ok) throw new Error('Delete failed');

            if (currentProject === name) {
                currentProject = null;
                activeFile = null;
                editorDirty = false;
                filesData = [];
                fileTree.innerHTML = '';
                fileActions.style.display = 'none';
                generatedData = null;
                btnDownload.disabled = true;
                setContentMode('placeholder');
            }
            await loadProjects();
        } catch (e) {
            alert('Error deleting project: ' + e.message);
        }
    }

    // --- Existing functionality ---
    function toggleAll(checked) {
        fileTree.querySelectorAll('input[type="checkbox"]').forEach(cb => {
            cb.checked = checked;
            cb.indeterminate = false;
        });
    }

    function getSelections() {
        const selections = [];
        const seen = {};

        fileTree.querySelectorAll('.section-cb:checked').forEach(cb => {
            const fn = cb.dataset.filename;
            if (!seen[fn]) {
                seen[fn] = { filename: fn, sections: [] };
                selections.push(seen[fn]);
            }
            seen[fn].sections.push(cb.dataset.section);
        });

        return selections;
    }

    // Debounced auto-generate
    let generateTimer = null;
    function scheduleGenerate() {
        clearTimeout(generateTimer);
        generateTimer = setTimeout(() => {
            if (currentProject && getSelections().length > 0) generate();
        }, 300);
    }

    async function generate() {
        const selections = getSelections();
        if (selections.length === 0) {
            generatedData = null;
            preview.innerHTML = '';
            btnDownload.disabled = true;
            setContentMode('placeholder');
            return;
        }

        try {
            const resp = await fetch(BASE + '/api/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    project: currentProject,
                    selections: selections,
                }),
            });

            generatedData = await resp.json();
            renderPreview();
            setContentMode('preview');
            btnDownload.disabled = false;
        } catch (e) {
            alert('Error generating cheatsheet: ' + e.message);
        }
    }

    function buildCardsHtml() {
        const layout = layoutSelect.value;
        const useGroupWrap = (layout === 'sidebyside');

        const groups = [];
        let currentGroup = null;
        generatedData.sections.forEach(sec => {
            if (!currentGroup || currentGroup.title !== sec.source_title) {
                currentGroup = { title: sec.source_title, sections: [] };
                groups.push(currentGroup);
            }
            currentGroup.sections.push(sec);
        });

        let html = '<div class="cheatsheet-columns">';
        let colorIndex = 0;

        groups.forEach(group => {
            if (useGroupWrap) html += '<div class="source-group">';
            html += '<div class="source-group-header">' + escapeHtml(group.title) + '</div>';
            group.sections.forEach(sec => {
                const ci = colorIndex % 10;
                html += '<div class="card" data-color-index="' + ci + '">';
                html += '<div class="card-header color-' + ci + '">' + escapeHtml(sec.heading) + '</div>';
                html += '<div class="card-body">' + sec.content_html + '</div>';
                html += '</div>';
                colorIndex++;
            });
            if (useGroupWrap) html += '</div>';
        });

        html += '</div>';
        return html;
    }

    function renderPreview() {
        if (!generatedData) return;

        const theme = themeSelect.value;
        const layout = layoutSelect.value;
        const columns = columnsSelect.value;
        const fontSize = fontSizeSlider.value;
        const orientation = orientationSelect.value;
        const rootClass = 'cheatsheet-root theme-' + theme + ' layout-' + layout;
        const cardsHtml = buildCardsHtml();

        // Page dimensions in px (1mm ≈ 3.7795px at 96dpi)
        const MM = 3.7795;
        const PAGE_MARGIN = 8 * MM;
        const isLandscape = orientation === 'landscape';
        const pageW = (isLandscape ? 297 : 210) * MM;
        const pageH = (isLandscape ? 210 : 297) * MM;
        const contentH = pageH - PAGE_MARGIN * 2;

        // Single continuous paper with page-break guides
        preview.className = 'preview-pages';
        preview.style.cssText = '';
        preview.innerHTML = '<div class="preview-page" style="width:' + pageW + 'px;min-height:' + pageH + 'px;padding:' + PAGE_MARGIN + 'px;position:relative;">'
            + '<div class="' + rootClass + '" style="font-size:' + fontSize + 'pt;--col-count:' + columns + ';">'
            + cardsHtml
            + '</div></div>';

        // Add dashed page-break guide lines
        const pageEl = preview.querySelector('.preview-page');
        const totalH = pageEl.scrollHeight;
        for (let y = pageH; y < totalH; y += contentH) {
            const guide = document.createElement('div');
            guide.className = 'page-break-guide';
            guide.style.top = y + 'px';
            pageEl.appendChild(guide);
        }
    }

    function updatePreviewStyles() {
        if (!generatedData) return;
        renderPreview();
    }

    // --- Config persistence ---
    let savedFileOrder = null;

    async function loadConfig(projectName) {
        savedFileOrder = null;
        try {
            const resp = await fetch(BASE + '/api/project/' + encodeURIComponent(projectName) + '/config');
            if (!resp.ok) return;
            const cfg = await resp.json();
            if (cfg.theme) themeSelect.value = cfg.theme;
            if (cfg.layout) layoutSelect.value = cfg.layout;
            if (cfg.columns) columnsSelect.value = cfg.columns;
            if (cfg.fontSize) {
                fontSizeSlider.value = cfg.fontSize;
                fontSizeDisplay.textContent = cfg.fontSize + 'pt';
            }
            if (cfg.orientation) orientationSelect.value = cfg.orientation;
            if (cfg.pageBreak !== undefined) pageBreakToggle.checked = cfg.pageBreak;
            if (cfg.fileOrder) savedFileOrder = cfg.fileOrder;
        } catch (e) {
            // Ignore — use defaults
        }
    }

    let saveConfigTimer = null;
    function scheduleSaveConfig() {
        clearTimeout(saveConfigTimer);
        saveConfigTimer = setTimeout(saveConfig, 400);
    }

    function getFileOrder() {
        const order = [];
        fileTree.querySelectorAll('.file-group').forEach(group => {
            const fn = group.dataset.filename;
            const sections = [];
            group.querySelectorAll('.section-list li').forEach(li => {
                sections.push(li.dataset.section);
            });
            order.push({ filename: fn, sections: sections });
        });
        return order;
    }

    async function saveConfig() {
        if (!currentProject) return;
        const cfg = {
            theme: themeSelect.value,
            layout: layoutSelect.value,
            columns: columnsSelect.value,
            fontSize: fontSizeSlider.value,
            orientation: orientationSelect.value,
            pageBreak: pageBreakToggle.checked,
            fileOrder: getFileOrder(),
        };
        try {
            await fetch(BASE + '/api/project/' + encodeURIComponent(currentProject) + '/config', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(cfg),
            });
        } catch (e) {
            // Ignore save errors silently
        }
    }

    async function downloadPdf() {
        if (!generatedData) return;

        btnDownload.disabled = true;
        setBtnText(btnDownload, 'Generating...');

        try {
            const resp = await fetch(BASE + '/api/pdf', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    project: currentProject,
                    selections: getSelections(),
                    theme: themeSelect.value,
                    layout: layoutSelect.value,
                    columns: columnsSelect.value,
                    fontSize: fontSizeSlider.value,
                    orientation: orientationSelect.value,
                    pageBreak: pageBreakToggle.checked,
                }),
            });

            if (!resp.ok) throw new Error('PDF generation failed');

            const blob = await resp.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = (currentProject || 'cheatsheet') + '.pdf';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
        } catch (e) {
            alert('Error generating PDF: ' + e.message);
        } finally {
            btnDownload.disabled = false;
            setBtnText(btnDownload, 'Download PDF');
        }
    }

    function setBtnText(btn, text) {
        const svg = btn.querySelector('svg');
        if (svg) {
            btn.textContent = '';
            btn.appendChild(svg);
            btn.appendChild(document.createTextNode(' ' + text));
        } else {
            btn.textContent = text;
        }
    }

    function escapeHtml(str) {
        const div = document.createElement('div');
        div.textContent = str;
        return div.innerHTML;
    }
})();
