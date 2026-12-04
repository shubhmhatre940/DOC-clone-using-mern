import React, { useEffect, useRef, useState } from 'react';
import { uploadMediaFile } from '../../api/media';
import { useEditor, EditorContent, Extension, Node } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import Underline from '@tiptap/extension-underline';
import Placeholder from '@tiptap/extension-placeholder';
import Collaboration from '@tiptap/extension-collaboration';
import CollaborationCursor from '@tiptap/extension-collaboration-cursor';
import { TextStyle, FontSize } from '@tiptap/extension-text-style';
import FontFamily from '@tiptap/extension-font-family';
import { Color } from '@tiptap/extension-color';
import { Highlight } from '@tiptap/extension-highlight';
import TiptapImage from '@tiptap/extension-image';
import TiptapLink from '@tiptap/extension-link';
import { Table as TiptapTable } from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableHeader from '@tiptap/extension-table-header';
import TableCell from '@tiptap/extension-table-cell';
import EditorToolbar from './EditorToolbar';
import CommentBubble from '../comments/CommentBubble';
import PageLayoutContainer from './PageLayoutContainer';
import { ColumnBlock, ColumnBreak } from './ColumnExtension';

// Custom extension to attach block-level formatting (text direction dir="rtl|ltr" and CSS styles)
const BlockFormatting = Extension.create({
  name: 'blockFormatting',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading', 'blockquote'],
        attributes: {
          dir: {
            default: null,
            parseHTML: (element) => element.getAttribute('dir') || null,
            renderHTML: (attributes) => (attributes.dir ? { dir: attributes.dir } : {})
          },
          blockStyle: {
            default: null,
            parseHTML: (element) => element.getAttribute('style') || null,
            renderHTML: (attributes) => (attributes.blockStyle ? { style: attributes.blockStyle } : {})
          }
        }
      }
    ];
  }
});

// Enhanced Audio Node Extension supporting direct audio playback in doc canvas
const CustomAudio = Node.create({
  name: 'audio',
  group: 'block',
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      src: {
        default: null,
      },
      controls: {
        default: true,
      }
    };
  },
  parseHTML() {
    return [
      {
        tag: 'audio',
        getAttrs: (element) => ({
          src: element.getAttribute('src')
        })
      }
    ];
  },
  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      { class: 'audio-embed-container my-3 p-2 bg-gray-50 dark:bg-neutral-800 border border-gray-200 dark:border-neutral-700 rounded-xl inline-block shadow-xs select-none' },
      ['p', { class: 'text-[11px] font-semibold text-gray-500 dark:text-gray-400 mb-1 flex items-center gap-1.5' }, '🎵 Audio Clip'],
      ['audio', { controls: true, src: HTMLAttributes.src, class: 'h-9 outline-none' }]
    ];
  }
});

const CustomTableCell = TableCell.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      backgroundColor: {
        default: null,
        parseHTML: (element) => element.style.backgroundColor || element.getAttribute('data-bg-color') || null,
        renderHTML: (attributes) => {
          if (!attributes.backgroundColor) return {};
          return {
            style: `background-color: ${attributes.backgroundColor} !important;`,
            'data-bg-color': attributes.backgroundColor
          };
        }
      }
    };
  }
});

// Enhanced Image supporting sizing (25%, 50%, 75%, 100%) and text wrap / alignment
const CustomImage = TiptapImage.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute('width') || element.style.width || null,
        renderHTML: (attributes) => {
          if (!attributes.width) return {};
          return { width: attributes.width, style: `width: ${attributes.width}; max-width: 100%; height: auto;` };
        }
      },
      alignment: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-align') || null,
        renderHTML: (attributes) => {
          if (attributes.alignment === 'center') {
            return { 'data-align': 'center', style: 'display: block; margin: 12px auto;' };
          }
          if (attributes.alignment === 'left') {
            return { 'data-align': 'left', style: 'float: left; margin: 0 16px 12px 0;' };
          }
          if (attributes.alignment === 'right') {
            return { 'data-align': 'right', style: 'float: right; margin: 0 0 12px 16px;' };
          }
          if (attributes.alignment === 'inline') {
            return { 'data-align': 'inline', style: 'display: inline-block; vertical-align: middle; margin: 4px;' };
          }
          return {};
        }
      }
    };
  }
});

const TiptapEditor = ({
  initialContent,
  onContentChange,
  ydoc,
  provider,
  currentUser,
  isEditable = true,
  onEditorReady,
  showToolbar = true,
  zoomLevel = 100,
  showLineNumbers = false,
  onStartComment,
  isReadingMode = false,
  onExitReadingMode,
  pageSettings = {},
  onUpdatePageSettings,
  isEditingHeaderFooter = false,
  onCloseHeaderFooter
}) => {
  // Bug 4 — ref to editor so the paste handler closure can always read the current instance
  const editorRef = useRef(null);
  const effectiveEditable = isEditable && !isReadingMode;
  // Build extension list dynamically based on collaboration availability
  const extensions = [
    StarterKit.configure({
      // Disable built-in history if Yjs is handling undo/redo
      history: !ydoc,
      heading: {
        levels: [1, 2, 3, 4, 5, 6]
      }
    }),
    Underline,
    BlockFormatting,
    ColumnBlock,
    ColumnBreak,
    TextStyle,
    FontFamily,
    FontSize,
    Color,
    Highlight.configure({
      multicolor: true
    }),
    TextAlign.configure({
      types: ['heading', 'paragraph']
    }),
    Placeholder.configure({
      placeholder: isEditable ? "Type '@' to insert, or start writing..." : 'Read only document'
    }),
    CustomImage.configure({
      inline: true,
      allowBase64: true
    }),
    TiptapLink.configure({
      openOnClick: false,
      HTMLAttributes: {
        class: 'text-blue-600 underline cursor-pointer'
      }
    }),
    TiptapTable.configure({
      resizable: true
    }),
    TableRow,
    TableHeader,
    CustomTableCell,
    CustomAudio
  ];

  // Attach Yjs collaboration if ydoc is provided
  if (ydoc) {
    extensions.push(
      Collaboration.configure({
        document: ydoc
      })
    );
  }

  // Attach real-time collaborative cursor presence if provider is provided
  if (provider && currentUser) {
    extensions.push(
      CollaborationCursor.configure({
        provider,
        user: {
          name: currentUser.name || 'Anonymous',
          color: currentUser.color || '#1a73e8'
        }
      })
    );
  }

  const editor = useEditor(
    {
      editable: isEditable,
      extensions,
      content: !ydoc ? initialContent || '' : undefined,
      editorProps: {
        attributes: {
          class: `focus:outline-none min-h-[850px] text-gray-800 ${!isEditable ? 'cursor-default select-text' : ''
            }`,
          spellcheck: 'true'
        },
        handleKeyDown: (view, event) => {
          if (event.key === 'Tab') {
            event.preventDefault();
            view.dispatch(view.state.tr.insertText('\u00A0\u00A0\u00A0\u00A0'));
            return true;
          }
          if ((event.ctrlKey || event.metaKey) && event.key === '\\') {
            event.preventDefault();
            editorRef.current?.chain().focus().unsetAllMarks().clearNodes().run();
            return true;
          }
          return false;
        },
        // Bug 3 + Bug 4 — Custom paste handler
        handlePaste: (view, event) => {
          const clipboardData = event.clipboardData;
          if (!clipboardData) return false;

          // Bug 4 — Check for image in clipboard first
          const items = Array.from(clipboardData.items || []);
          const imageItem = items.find(
            (item) => item.kind === 'file' && item.type.startsWith('image/')
          );

          if (imageItem) {
            event.preventDefault();
            const file = imageItem.getAsFile();
            if (!file) return true;

            // Reuse existing upload pipeline (same as Insert > Image)
            uploadMediaFile(file)
              .then((data) => {
                const src = data?.url || data?.src || data?.fileUrl;
                if (src && editorRef.current) {
                  editorRef.current
                    .chain()
                    .focus()
                    .setImage({ src, alt: 'Pasted Image' })
                    .run();
                }
              })
              .catch((err) => {
                console.error('[Image Paste] Upload failed:', err);
                // Graceful fallback: try base64 inline embed
                const reader = new FileReader();
                reader.onload = (e) => {
                  if (e.target?.result && editorRef.current) {
                    editorRef.current
                      .chain()
                      .focus()
                      .setImage({ src: e.target.result, alt: 'Pasted Image' })
                      .run();
                  }
                };
                reader.readAsDataURL(file);
              });
            return true; // Handled
          }

          // Bug 3 — Preserve inline formatting on paste
          // If the clipboard has text/html, use it (preserves font-size, bold, etc.)
          // TipTap's default Ctrl+V already uses text/html when available, but some
          // configurations strip marks. We explicitly parse and insert the HTML slice.
          const html = clipboardData.getData('text/html');
          if (html) {
            // Let TipTap's built-in HTML paste handling run — it respects marks.
            // Returning false here delegates to TipTap's own pasteRules which DO
            // preserve inline formatting from HTML (font-size included via textStyle).
            return false;
          }

          // Plain text fallback — insert without stripping
          return false;
        }
      },
      onUpdate: ({ editor }) => {
        const html = editor.getHTML();
        queueMicrotask(() => {
          onContentChange(html);
        });
      }
    },
    [ydoc, provider, isEditable]
  );

  // Keep editorRef in sync so the paste handler (stable closure) always has current editor
  useEffect(() => {
    editorRef.current = editor;
  }, [editor]);

  const hasSeededRef = useRef(false);

  // Seed initial content into editor and Yjs document (runs for templates, docx upload, etc.)
  useEffect(() => {
    if (!editor || !initialContent || initialContent === '<p></p>' || hasSeededRef.current) return;

    const seedContent = () => {
      if (hasSeededRef.current) return;

      const xmlFragment = ydoc?.getXmlFragment('default');
      const isFragmentEmpty = !xmlFragment || xmlFragment.length === 0;
      const currentHtml = editor.getHTML();
      const isEditorEmpty = editor.isEmpty || currentHtml === '<p></p>' || currentHtml.trim() === '';

      if (isFragmentEmpty || isEditorEmpty) {
        hasSeededRef.current = true;
        editor.commands.setContent(initialContent, { emitUpdate: true });
      }
    };

    if (!ydoc) {
      seedContent();
      return;
    }

    if (provider) {
      if (provider.synced) {
        seedContent();
      } else {
        const handleSynced = (isSynced) => {
          if (isSynced) {
            seedContent();
          }
        };

        provider.on('synced', handleSynced);
        provider.on('sync', handleSynced);

        // Fallback: When socket connects and fragment is still empty, seed content
        const fallbackTimer = setTimeout(() => {
          if (provider.wsconnected && !hasSeededRef.current) {
            seedContent();
          }
        }, 300);

        return () => {
          provider.off('synced', handleSynced);
          provider.off('sync', handleSynced);
          clearTimeout(fallbackTimer);
        };
      }
    }
  }, [initialContent, editor, ydoc, provider]);

  // Synchronize editable property if permissions or reading mode change dynamically
  useEffect(() => {
    if (editor) {
      editor.setEditable(effectiveEditable);
    }
  }, [effectiveEditable, editor]);

  // Expose editor instance to parent (for Edit menu bar commands)
  useEffect(() => {
    if (editor && onEditorReady) {
      const timer = setTimeout(() => {
        onEditorReady(editor);
      }, 0);
      return () => clearTimeout(timer);
    }
  }, [editor, onEditorReady]);

  // Track selection to display floating comment bubble
  const [bubblePos, setBubblePos] = useState(null);
  const [selectedText, setSelectedText] = useState('');
  const [selectionRange, setSelectionRange] = useState({ from: 0, to: 0 });

  useEffect(() => {
    if (!editor) return;

    const handleSelection = () => {
      const { from, to, empty } = editor.state.selection;
      if (empty || from === to) {
        setBubblePos(null);
        return;
      }

      const text = editor.state.doc.textBetween(from, to, ' ');
      if (!text || !text.trim()) {
        setBubblePos(null);
        return;
      }

      setSelectedText(text);
      setSelectionRange({ from, to });

      try {
        const view = editor.view;
        const coords = view.coordsAtPos(from);
        const endCoords = view.coordsAtPos(to);
        const midX = (coords.left + endCoords.right) / 2;
        const topY = Math.min(coords.top, endCoords.top);

        setBubblePos({
          left: midX,
          top: topY
        });
      } catch {
        setBubblePos(null);
      }
    };

    editor.on('selectionUpdate', handleSelection);
    return () => {
      editor.off('selectionUpdate', handleSelection);
    };
  }, [editor]);

  const handleStartComment = () => {
    if (onStartComment && selectedText) {
      onStartComment({
        selectedText,
        selectionRange
      });
      setBubblePos(null);
    }
  };

  return (
    <div className="flex flex-col flex-1 bg-[#f8f9fa] dark:bg-[#18191b] overflow-y-auto relative transition-colors">
      {/* Reading Mode Floating Status Banner */}
      {isReadingMode && (
        <div className="bg-amber-50/95 backdrop-blur-xs border-b border-amber-200 px-4 py-2 flex items-center justify-between text-xs text-amber-900 z-20 animate-in fade-in duration-150">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span>
            <span className="font-semibold">Reading mode</span>
            <span className="text-amber-700 hidden sm:inline">— Non-editable clean view. Live collaborative edits will still appear in real time.</span>
          </div>
          {onExitReadingMode && (
            <button
              type="button"
              onClick={onExitReadingMode}
              className="px-2.5 py-1 rounded bg-white border border-amber-300 hover:bg-amber-100 font-medium text-amber-800 transition cursor-pointer shadow-2xs text-xs"
            >
              Exit reading mode
            </button>
          )}
        </div>
      )}

      {/* Floating Add Comment Trigger */}
      {!isReadingMode && (
        <CommentBubble
          visible={!!bubblePos}
          position={bubblePos}
          onClick={handleStartComment}
        />
      )}

      {/* Google Docs / MS Word Formatting Ribbon Toolbar (Toggleable from View menu) */}
      {showToolbar && !isReadingMode && (
        <EditorToolbar
          editor={editor}
          editable={isEditable}
          onOpenGrammarCheck={onCloseHeaderFooter?.onOpenGrammarCheck || pageSettings?.onOpenGrammarCheck}
          onOpenWordCount={pageSettings?.onOpenWordCount}
          onOpenTableModal={pageSettings?.onOpenTableModal}
          onOpenImageModal={pageSettings?.onOpenImageModal}
        />
      )}

      {/* Editor Canvas Area with Page Layout (Pageless vs Paginated, Orientation, Headers/Footers, Page Numbers) */}
      <PageLayoutContainer
        isPageless={pageSettings.isPageless}
        orientation={pageSettings.orientation}
        headerText={pageSettings.headerText}
        footerText={pageSettings.footerText}
        showPageNumbers={pageSettings.showPageNumbers}
        pageNumberPosition={pageSettings.pageNumberPosition}
        onUpdatePageSettings={onUpdatePageSettings}
        isEditable={effectiveEditable}
        zoomLevel={zoomLevel}
        showLineNumbers={showLineNumbers}
        isReadingMode={isReadingMode}
        editor={editor}
        isEditingHeaderFooter={isEditingHeaderFooter}
        onCloseHeaderFooter={onCloseHeaderFooter}
        showHeaderFooter={pageSettings.showHeaderFooter}
      >
        <EditorContent editor={editor} />
      </PageLayoutContainer>
    </div>
  );
};

export default TiptapEditor;
