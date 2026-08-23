window.__ModuleLoader__.load({
	id: "dsh-im-plugin",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// client/composer-attach.tsx
var composer_attach_exports = {};
__export(composer_attach_exports, {
  NS: () => NS,
  apply: () => apply,
  en: () => en,
  inject: () => inject,
  zh: () => zh
});
module.exports = __toCommonJS(composer_attach_exports);
var import_react_dom = require("react-dom");
var import_react = require("react");
var import_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
var import_jsx_runtime = require("react/jsx-runtime");
var NS = "im-composer-attach";
var zh = {
  "attach.add": "\u6DFB\u52A0\u9644\u4EF6",
  "attach.dropTitle": "\u91CA\u653E\u4EE5\u6DFB\u52A0\u56FE\u7247",
  "attach.dropDesc": "\u5355\u6761\u6D88\u606F\u6700\u591A {count} \u5F20\uFF0C\u5355\u5F20\u4E0D\u8D85\u8FC7 {size}",
  "attach.dropBlocked": "\u5F53\u524D\u65E0\u6CD5\u6DFB\u52A0\u56FE\u7247",
  "attach.pending": "\u5F85\u53D1\u9001\u56FE\u7247",
  "attach.openOriginal": "\u67E5\u770B\u539F\u56FE",
  "attach.remove": "\u79FB\u9664 {name}",
  "attach.preview": "\u56FE\u7247\u9884\u89C8",
  "attach.closePreview": "\u5173\u95ED\u9884\u89C8",
  "attach.readFailed": "\u6587\u4EF6\u8BFB\u53D6\u5931\u8D25\uFF1A{name}",
  "attach.uploadFailed": "\u4E0A\u4F20\u5931\u8D25\uFF1A{name}",
  "attach.insertFailed": "\u65E0\u6CD5\u5199\u5165\u8F93\u5165\u6846\uFF1A{name}"
};
var en = {
  "attach.add": "Add attachments",
  "attach.dropTitle": "Drop to add images",
  "attach.dropDesc": "Up to {count} images per message, {size} each",
  "attach.dropBlocked": "Images can't be added right now",
  "attach.pending": "Pending images",
  "attach.openOriginal": "Open original",
  "attach.remove": "Remove {name}",
  "attach.preview": "Image preview",
  "attach.closePreview": "Close preview",
  "attach.readFailed": "Failed to read file: {name}",
  "attach.uploadFailed": "Upload failed: {name}",
  "attach.insertFailed": "Can't write into the input box: {name}"
};
var css = `
.dsh-im-attach-bar{min-width:0;display:flex;align-items:flex-start;gap:8px;padding:10px 12px 0}
.dsh-im-attach-button{background:var(--dsw-specific-selector);width:28px;height:28px;color:var(--dsw-alias-label-primary);cursor:pointer;border:none;border-radius:999px;flex:none;place-items:center;display:grid}
.dsh-im-attach-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-solid)}
.dsh-im-attach-button:disabled{opacity:.5;cursor:default}
.dsh-im-attach-rail{scrollbar-width:none;--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);gap:10px;display:flex;overflow-x:auto;min-width:0;padding:2px 0}
.dsh-im-attach-rail::-webkit-scrollbar{display:none}
.dsh-im-attach-item{flex:none;width:64px;height:64px;position:relative}
.dsh-im-attach-thumb{border:1px solid var(--dsw-alias-border-l2-darkmode-thin);background:var(--dsw-alias-interactive-bg-hover);cursor:zoom-in;border-radius:16px;width:64px;height:64px;padding:0;overflow:hidden;display:block}
.dsh-im-attach-thumb img{object-fit:cover;width:100%;height:100%;display:block}
.dsh-im-attach-remove{z-index:1;background:var(--dsw-alias-button-contrast-fill);width:18px;height:18px;color:var(--dsw-alias-label-primary-inverted);cursor:pointer;opacity:0;border:none;border-radius:50%;place-items:center;padding:0;transition:opacity .2s ease-in-out;display:grid;position:absolute;top:4px;right:4px}
.dsh-im-attach-item:hover .dsh-im-attach-remove,.dsh-im-attach-remove:focus-visible{opacity:1}
@media (pointer:coarse){.dsh-im-attach-remove{opacity:1}}
@media (prefers-reduced-motion:reduce){.dsh-im-attach-remove{transition:none}}
.dsh-im-attach-mask{z-index:1000;pointer-events:none;background-color:var(--dsw-alias-bg-mask-drop);backdrop-filter:blur(10px);justify-content:center;align-items:center;display:flex;position:fixed;inset:0}
.dsh-im-attach-wrap{color:var(--dsw-alias-label-primary);text-align:center;font-family:var(--dsw-font-family);padding:0 40px}
.dsh-im-attach-wrapTitle{font:var(--dsw-font-l-20)}
.dsh-im-attach-wrapDesc{font:var(--dsw-font-s-14);color:var(--dsw-alias-label-tertiary);white-space:pre-wrap;margin-top:16px}
.dsh-im-attach-backdrop{z-index:1000;place-items:center;padding:40px;display:grid;position:fixed;inset:0}
.dsh-im-attach-backMask{background:var(--dsw-alias-bg-mask-1);backdrop-filter:var(--dsw-mask-blur);position:absolute;inset:0}
.dsh-im-attach-image{object-fit:contain;background:var(--dsw-specific-input-major);max-width:min(100%,1600px);max-height:calc(100vh - 80px);box-shadow:var(--dsw-shadow-lv3);border-radius:12px;position:relative}
.dsh-im-attach-close{z-index:1;border:1px solid var(--dsw-alias-border-l2-darkmode-thin);background:var(--dsw-specific-input-major);width:36px;height:36px;color:var(--dsw-alias-label-primary);cursor:pointer;border-radius:999px;place-items:center;display:grid;position:fixed;top:20px;right:20px}
.dsh-im-attach-toastLayer{pointer-events:none;position:fixed;bottom:28px;left:50%;transform:translateX(-50%);z-index:1200;flex-direction:column;align-items:center;gap:8px;display:flex;width:max-content;max-width:min(92vw,520px)}
.dsh-im-attach-toast{background:var(--dsw-specific-input-major);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2-darkmode-thin);box-shadow:var(--dsw-shadow-lv2);border-radius:10px;padding:8px 14px;font:var(--dsw-font-s-14);font-family:var(--dsw-font-family);word-break:break-all}
`;
var tagId = "dsh-im-plugin/composer-attach.css";
if (typeof document !== "undefined" && document.querySelector(`style[data-plugin-css="${tagId}"]`) === null) {
  const tag = document.createElement("style");
  tag.dataset.plugin = "dsh-im-plugin";
  tag.dataset.pluginCss = tagId;
  tag.textContent = css;
  document.head.appendChild(tag);
}
var TEXT_EXTENSIONS = /* @__PURE__ */ new Set([
  "md",
  "markdown",
  "txt",
  "log",
  "json",
  "yaml",
  "yml",
  "js",
  "ts",
  "jsx",
  "tsx",
  "py",
  "rb",
  "go",
  "rs",
  "java",
  "c",
  "cpp",
  "h",
  "sh",
  "bash",
  "css",
  "html",
  "xml",
  "svg",
  "csv",
  "ini",
  "conf",
  "env",
  "sql"
]);
var TEXT_INLINE_MAX_BYTES = 512 * 1024;
var SNIFF_MAX_BYTES = 1024 * 1024;
var SNIFF_SAMPLE_BYTES = 64 * 1024;
function extensionOf(name) {
  const base = name.split(/[\\/]/).pop() || "";
  const dot = base.lastIndexOf(".");
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : "";
}
function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
function readTextFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("FileReader failed"));
    reader.readAsText(file);
  });
}
async function decodesAsUtf8(file) {
  try {
    const head = await file.slice(0, SNIFF_SAMPLE_BYTES).arrayBuffer();
    new TextDecoder("utf-8", { fatal: true }).decode(head);
    return true;
  } catch {
    return false;
  }
}
async function isTextualFile(file) {
  if (file.type.startsWith("text/")) return true;
  const ext = extensionOf(file.name);
  if (ext !== "") return TEXT_EXTENSIONS.has(ext);
  if (file.size <= SNIFF_MAX_BYTES) return decodesAsUtf8(file);
  return false;
}
function guiUserId() {
  const key = "dsh-im-gui-user";
  try {
    const existing = localStorage.getItem(key);
    if (existing) return existing;
    const created = `gui-${Math.random().toString(16).slice(2, 10)}`;
    localStorage.setItem(key, created);
    return created;
  } catch {
    return "gui";
  }
}
async function uploadAttachment(file, userId) {
  const body = new FormData();
  body.append("userId", userId);
  body.append("file", file, file.name);
  const res = await fetch("/api/upload", { method: "POST", body });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}
function appendToComposerDraft(anchor, text) {
  const card = anchor?.closest("[data-composer-card]");
  const textarea = card instanceof HTMLElement ? card.querySelector("textarea") : null;
  if (!(textarea instanceof HTMLTextAreaElement)) return false;
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")?.set;
  if (typeof setter !== "function") return false;
  const previous = textarea.value;
  const glue = previous.length > 0 && !previous.endsWith("\n") ? "\n" : "";
  setter.call(textarea, `${previous}${glue}${text}`);
  textarea.dispatchEvent(new Event("input", { bubbles: true }));
  textarea.focus();
  const end = textarea.value.length;
  textarea.setSelectionRange(end, end);
  return true;
}
function AttachToast({ text, onDone }) {
  (0, import_react.useEffect)(() => {
    const timer = window.setTimeout(onDone, 3e3);
    return () => {
      window.clearTimeout(timer);
    };
  }, [onDone]);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-im-attach-toast", role: "status", children: text });
}
function ComposerAttachBar({ attachments, canAcceptDrop, onAddImages, onRemoveImage, dropLimits, t }) {
  const inputRef = (0, import_react.useRef)(null);
  const [preview, setPreview] = (0, import_react.useState)(null);
  const [dragActive, setDragActive] = (0, import_react.useState)(false);
  const [dockTarget, setDockTarget] = (0, import_react.useState)(null);
  const [toasts, setToasts] = (0, import_react.useState)([]);
  const toastSeq = (0, import_react.useRef)(0);
  const dragDepth = (0, import_react.useRef)(0);
  const pushToast = (0, import_react.useMemo)(() => (text) => {
    toastSeq.current += 1;
    const id = toastSeq.current;
    setToasts((current) => [...current.slice(-2), { id, text }]);
  }, []);
  const dismissToast = (0, import_react.useMemo)(() => (id) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);
  (0, import_react.useEffect)(() => {
    const card = inputRef.current?.closest("[data-composer-card]");
    if (!(card instanceof HTMLElement)) {
      console.warn("[dsh-im-plugin] \u7ED3\u6784\u63A2\u6D4B\u5931\u8D25\uFF1A\u672A\u89C1 [data-composer-card]\uFF0C\u{1F4CE} \u6309\u94AE\u7EF4\u6301\u5E2D\u4F4D\u539F\u4F4D\uFF08\u8F93\u5165\u5361\u9876\u90E8\uFF09");
      return;
    }
    const scrollElement = card.querySelector("[data-input-scroll]");
    const row = scrollElement instanceof HTMLElement ? scrollElement.nextElementSibling : null;
    if (!(row instanceof HTMLElement) || row.querySelector("textarea") !== null) {
      console.warn("[dsh-im-plugin] \u7ED3\u6784\u63A2\u6D4B\u5931\u8D25\uFF1A\u672A\u89C1\u5E95\u90E8\u5DE5\u5177\u884C\uFF0C\u{1F4CE} \u6309\u94AE\u7EF4\u6301\u5E2D\u4F4D\u539F\u4F4D\uFF08\u8F93\u5165\u5361\u9876\u90E8\uFF09");
      return;
    }
    const first = row.firstElementChild;
    const target = first instanceof HTMLElement ? first : row;
    setDockTarget(target);
  }, []);
  const handleFiles = (0, import_react.useMemo)(() => async (files) => {
    for (const file of files) {
      if (file.type.startsWith("image/")) {
        onAddImages([file]);
        continue;
      }
      if (file.size > 0 && file.size <= TEXT_INLINE_MAX_BYTES && await isTextualFile(file)) {
        try {
          const content = await readTextFile(file);
          if (!appendToComposerDraft(inputRef.current, `[\u6587\u4EF6\uFF1A${file.name}]
${content}
[/\u6587\u4EF6]`)) {
            pushToast(`${t("attach.insertFailed", { name: file.name })}`);
          }
        } catch (err) {
          pushToast(`${t("attach.readFailed", { name: file.name })} ${err instanceof Error ? err.message : ""}`.trim());
        }
        continue;
      }
      try {
        const uploaded = await uploadAttachment(file, guiUserId());
        const location = uploaded.path ?? uploaded.url;
        const inserted = appendToComposerDraft(
          inputRef.current,
          `[\u9644\u4EF6\u5DF2\u4E0A\u4F20] ${uploaded.fileName} (${formatSize(uploaded.size)}) \u2014 \u670D\u52A1\u5668\u8DEF\u5F84: ${location}`
        );
        if (!inserted) pushToast(`${t("attach.insertFailed", { name: file.name })}`);
      } catch (err) {
        pushToast(`${t("attach.uploadFailed", { name: file.name })} ${err instanceof Error ? err.message : ""}`.trim());
      }
    }
  }, [onAddImages, pushToast, t]);
  (0, import_react.useEffect)(() => {
    const fileTransfer = (event) => {
      const dataTransfer = event.dataTransfer;
      if (dataTransfer === null || !dataTransfer.types.includes("Files")) return null;
      return dataTransfer;
    };
    const reset = () => {
      dragDepth.current = 0;
      setDragActive(false);
    };
    const onDragEnter = (event) => {
      if (fileTransfer(event) === null) return;
      event.preventDefault();
      dragDepth.current += 1;
      setDragActive(true);
    };
    const onDragOver = (event) => {
      const dataTransfer = fileTransfer(event);
      if (dataTransfer === null) return;
      event.preventDefault();
      dataTransfer.dropEffect = canAcceptDrop ? "copy" : "none";
    };
    const onDragLeave = (event) => {
      if (fileTransfer(event) === null) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragActive(false);
      const leftViewport = event.clientX <= 0 || event.clientY <= 0 || event.clientX >= window.innerWidth || event.clientY >= window.innerHeight;
      if ((event.target === document.documentElement || event.target === document.body) && leftViewport) reset();
    };
    const onDrop = (event) => {
      const dataTransfer = fileTransfer(event);
      if (dataTransfer === null) return;
      event.preventDefault();
      reset();
      if (canAcceptDrop) onAddImages([...dataTransfer.files]);
    };
    document.addEventListener("dragenter", onDragEnter);
    document.addEventListener("dragover", onDragOver);
    document.addEventListener("dragleave", onDragLeave);
    document.addEventListener("drop", onDrop);
    window.addEventListener("dragend", reset);
    return () => {
      document.removeEventListener("dragenter", onDragEnter);
      document.removeEventListener("dragover", onDragOver);
      document.removeEventListener("dragleave", onDragLeave);
      document.removeEventListener("drop", onDrop);
      window.removeEventListener("dragend", reset);
    };
  }, [canAcceptDrop, onAddImages]);
  (0, import_react.useEffect)(() => {
    if (preview !== null && !attachments.some((attachment) => attachment.id === preview.id)) setPreview(null);
  }, [attachments, preview]);
  const closePreview = (0, import_react.useMemo)(() => () => setPreview(null), []);
  const onInputChange = (event) => {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = "";
    if (files.length > 0) void handleFiles(files);
  };
  const railItems = (0, import_react.useMemo)(() => attachments.map((attachment) => ({
    id: attachment.id,
    previewUrl: attachment.previewUrl,
    alt: attachment.file.name || t("attach.pending"),
    removeLabel: t("attach.remove", { name: attachment.file.name }),
    attachment
  })), [attachments, t]);
  const attachButton = /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_dsh_client_ui_primitives.Tooltip, { label: t("attach.add"), side: "top", children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
    "button",
    {
      type: "button",
      className: "dsh-im-attach-button",
      "aria-label": t("attach.add"),
      disabled: !canAcceptDrop,
      onClick: () => {
        inputRef.current?.click();
      },
      children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_dsh_client_ui_primitives.IconPaperclipOutline16, { size: 16 })
    }
  ) });
  return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
    dockTarget !== null && (0, import_react_dom.createPortal)(attachButton, dockTarget),
    /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      "input",
      {
        ref: inputRef,
        type: "file",
        multiple: true,
        hidden: true,
        onChange: onInputChange
      }
    ),
    (dockTarget === null || railItems.length > 0) && /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-im-attach-bar", children: [
      dockTarget === null && attachButton,
      railItems.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-im-attach-rail", role: "group", "aria-label": t("attach.pending"), children: railItems.map((item) => /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-im-attach-item", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-im-attach-thumb",
            title: t("attach.openOriginal"),
            onClick: () => {
              setPreview(item.attachment);
            },
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)("img", { src: item.previewUrl, alt: item.alt })
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
          "button",
          {
            type: "button",
            className: "dsh-im-attach-remove",
            "aria-label": item.removeLabel,
            onClick: () => {
              onRemoveImage(item.attachment.id);
            },
            children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_dsh_client_ui_primitives.IconCloseFill14, { size: 12 })
          }
        )
      ] }, item.id)) })
    ] }),
    toasts.length > 0 && (0, import_react_dom.createPortal)(
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-im-attach-toastLayer", children: toasts.map((toast) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)(AttachToast, { text: toast.text, onDone: () => dismissToast(toast.id) }, toast.id)) }),
      document.body
    ),
    dragActive && (0, import_react_dom.createPortal)(
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-im-attach-mask", role: "status", children: /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-im-attach-wrap", children: [
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-im-attach-wrapTitle", children: canAcceptDrop ? t("attach.dropTitle") : t("attach.dropBlocked") }),
        canAcceptDrop && dropLimits !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-im-attach-wrapDesc", children: t("attach.dropDesc", { count: dropLimits.count, size: dropLimits.size }) })
      ] }) }),
      document.body
    ),
    preview !== null && /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
      AttachLightbox,
      {
        src: preview.previewUrl,
        alt: preview.file.name || t("attach.pending"),
        dialogLabel: t("attach.preview"),
        closeLabel: t("attach.closePreview"),
        onClose: closePreview
      }
    )
  ] });
}
var inject = ["slots", "locale"];
function apply(ctx) {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), "im-composer-attach: dictionaries");
  ctx.slots.inject("conversation.input.attachments", () => ctx.slots.register({
    name: "conversation.input.attachments",
    locale: NS,
    // single 席位遮蔽规则：同 priority 抛错，低者渲染（ui-slots index.js register/entriesOfSlot）。
    // 官方 ui-attachment 占位为默认 0，本条目取 -1 接管；本插件卸载后官方实现自动恢复。
    priority: -1
  }, ComposerAttachBar));
}
function AttachLightbox({ src, alt, dialogLabel, closeLabel, onClose }) {
  const closeRef = (0, import_react.useRef)(null);
  const restoreRef = (0, import_react.useRef)(null);
  (0, import_react.useEffect)(() => {
    restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      restoreRef.current?.focus();
    };
  }, [onClose]);
  return (0, import_react_dom.createPortal)(
    /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: "dsh-im-attach-backdrop", role: "dialog", "aria-modal": "true", "aria-label": dialogLabel, children: [
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "dsh-im-attach-backMask", "aria-hidden": "true", onMouseDown: onClose }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("img", { className: "dsh-im-attach-image", src, alt }),
      /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { ref: closeRef, type: "button", className: "dsh-im-attach-close", "aria-label": closeLabel, onClick: onClose, children: /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_dsh_client_ui_primitives.IconCloseOutline16, { size: 16 }) })
    ] }),
    document.body
  );
}
		return module.exports;
	}
});
//# sourceMappingURL=client.js.map
