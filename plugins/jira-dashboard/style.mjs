export default `
.jd{
  --j-bg:var(--id-color-surface,#ffffff);
  --j-soft:var(--id-color-surface-subtle,#f6f7f9);
  --j-muted-bg:var(--id-color-surface-muted,var(--id-color-surface-subtle,#eef0f4));
  --j-hover:var(--id-color-surface-hover,var(--id-color-surface-subtle,#eaedf2));
  --j-border:var(--id-color-border,var(--id-color-border-subtle,#d9dde4));
  --j-border-soft:var(--id-color-border-subtle,#e7eaf0);
  --j-border-strong:var(--id-color-border-strong,var(--id-color-border,#bbc2cd));
  --j-text:var(--id-color-text,inherit);
  --j-muted:var(--id-color-text-muted,#545c68);
  --j-subtle:var(--id-color-text-subtle,var(--id-color-text-muted,#606874));
  --j-accent:var(--id-color-interaction,#5559d0);
  --j-accent-bg:color-mix(in srgb,var(--j-accent) 12%,transparent);
  --j-success:var(--id-color-success,#14734b);
  --j-success-bg:color-mix(in srgb,var(--j-success) 13%,transparent);
  --j-bad:var(--id-color-danger,#a12b32);
  --j-bad-bg:color-mix(in srgb,var(--j-bad) 12%,transparent);
  --j-warn:var(--id-color-warning,#875717);
  --j-warn-bg:color-mix(in srgb,var(--j-warn) 14%,transparent);
  --j-shadow:0 10px 28px color-mix(in srgb,var(--id-color-text,#20242c) 14%,transparent),0 2px 6px color-mix(in srgb,var(--id-color-text,#20242c) 8%,transparent);
  /* Height left for the table, board and detail panel. The screen measures --jd-work-h; the rest is a fallback. */
  --jd-fit:max(490px,var(--jd-work-h,calc(100vh - 300px)));
  display:grid;gap:10px;min-width:0;font-variant-numeric:tabular-nums;color:var(--j-text);position:relative;
}
.jd *,.jd *::before,.jd *::after{box-sizing:border-box}
/* Only this screen's own controls: they carry a jd- class or none. A rule here always beats the layered colour
   of a shared Litzio button, whatever its specificity, so shared buttons must not match. */
.jd :where(button,input,textarea,select):where(:not([class]),[class=""],[class*="jd-"]){font:inherit;color:inherit}
.jd button:not(:disabled){cursor:pointer}
.jd :focus-visible{outline:2px solid var(--j-accent);outline-offset:2px}
/* Litzio's screen layout spaces headings with two classes of specificity. The root class is doubled to keep
   this screen's own card titles level with what sits beside them. */
.jd.jd h2,.jd.jd h3,.jd.jd h4,.jd p{margin:0}
.jd p,.jd small{color:var(--j-muted)}
.jd .jd-accent{color:var(--j-accent)}
.jd .jd-danger{color:var(--j-bad);font-weight:500}
.jd .jd-success{color:var(--j-success)}
.jd .jd-warn{color:var(--j-warn)}
.jd .jd-key{color:var(--j-accent);font-family:var(--font-family-mono,monospace);font-size:12px;font-weight:600;white-space:nowrap}

/* Shared layout helpers */
.jd .jd-line,.jd .jd-between{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}
.jd .jd-between{justify-content:space-between}
.jd .jd-nowrap{flex-wrap:nowrap}
.jd .jd-panel{background:var(--j-bg);border:1px solid var(--j-border);border-radius:var(--id-radius-md,8px);min-width:0}
.jd .jd-pad{padding:12px 14px}

/* Buttons */
.jd .jd-btn{height:28px;padding:0 10px;border-radius:6px;border:1px solid var(--j-border);background:var(--j-bg);color:var(--j-text);font-size:12.5px;font-weight:500;display:inline-flex;align-items:center;justify-content:center;gap:5px;white-space:nowrap;transition:background 110ms,border-color 110ms}
.jd .jd-btn:hover:not(:disabled){background:var(--j-soft);border-color:var(--j-border-strong)}
.jd .jd-btn:disabled{opacity:0.45;cursor:not-allowed}
.jd .jd-btn-primary{background:var(--j-accent);border-color:var(--j-accent);color:var(--id-color-text-on-accent,#ffffff)}
.jd .jd-btn-primary:hover:not(:disabled){filter:brightness(0.94);background:var(--j-accent);border-color:var(--j-accent)}
.jd .jd-btn-ghost{background:transparent;border-color:transparent;color:var(--j-muted)}
.jd .jd-btn-ghost:hover:not(:disabled){background:var(--j-hover);border-color:transparent;color:var(--j-text)}
.jd .jd-btn-active{background:var(--j-accent-bg);color:var(--j-accent);border-color:color-mix(in srgb,var(--j-accent) 40%,transparent)}
.jd .jd-btn-icon{width:26px;height:26px;padding:0}
.jd .jd-btn-xs{height:22px;padding:0 7px;font-size:11.5px}

/* Top navigation row (3 tabs + unified Views menu) */
.jd .jd-nav-row{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--j-border-soft);gap:10px}
.jd .jd-nav-tabs{display:flex;align-items:center;gap:2px}
.jd .jd-nav-tab{position:relative;background:none;border:0;padding:7px 11px 9px;font-size:13.5px;font-weight:500;color:var(--j-muted);display:inline-flex;align-items:center;gap:6px;border-bottom:2px solid transparent;margin-bottom:-1px;white-space:nowrap}
.jd .jd-nav-tab:hover{color:var(--j-text)}
.jd .jd-nav-tab[aria-selected="true"]{color:var(--j-accent);border-bottom-color:var(--j-accent);font-weight:600}
.jd .jd-tab-count{font-size:11px;line-height:17px;padding:0 6px;min-width:38px;text-align:center;border-radius:99px;background:var(--j-muted-bg);color:var(--j-muted);font-weight:500}
.jd .jd-nav-tab[aria-selected="true"] .jd-tab-count{background:var(--j-accent-bg);color:var(--j-accent)}
.jd .jd-nav-right{display:flex;align-items:center;gap:6px;padding-bottom:4px}

/* Segmented control */
.jd .jd-seg{display:inline-flex;padding:2px;border-radius:7px;background:var(--j-muted-bg);border:1px solid var(--j-border-soft);flex:none}
.jd .jd-seg button{height:24px;padding:0 10px;border:0;border-radius:5px;background:transparent;color:var(--j-muted);font-size:12px;font-weight:500;white-space:nowrap}
.jd .jd-seg button[aria-pressed="true"]{background:var(--j-bg);color:var(--j-text);font-weight:600;box-shadow:0 1px 2px color-mix(in srgb,var(--id-color-text,#20242c) 12%,transparent)}

/* Toolbars */
.jd .jd-toolbar-stack{display:grid;gap:7px}
.jd .jd-toolbar-row{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:30px;flex-wrap:wrap}
.jd .jd-toolbar-main{display:flex;align-items:center;gap:6px;flex-wrap:nowrap;min-width:0}
.jd .jd-search-box{position:relative;display:flex;align-items:center;width:270px;min-width:190px;flex:0 1 270px}
.jd .jd-search-input{width:100%;height:28px;padding:0 28px 0 28px;border-radius:6px;border:1px solid var(--j-border-strong);background:var(--j-bg);font-size:12.5px}
.jd .jd-search-input:focus{outline:none;border-color:var(--j-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--j-accent) 20%,transparent)}
.jd .jd-search-icon{position:absolute;left:7px;border:0;background:transparent;padding:0;width:18px;height:18px;display:inline-grid;place-items:center;color:var(--j-subtle)}
.jd .jd-kbd{position:absolute;right:6px;font-family:var(--font-family-mono,monospace);font-size:11px;color:var(--j-subtle);border:1px solid var(--j-border);border-radius:4px;padding:0 4px;line-height:16px;pointer-events:none}

/* Preset pills & unified filter chips */
.jd .jd-preset{height:26px;padding:0 9px;border-radius:99px;border:1px solid var(--j-border);background:var(--j-bg);font-size:12px;color:var(--j-muted);font-weight:500;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;flex:none}
.jd .jd-preset:hover{background:var(--j-soft);color:var(--j-text)}
/* Same weight when pressed: a heavier label would be wider and push the pills after it. */
.jd .jd-preset[aria-pressed="true"]{background:var(--j-accent-bg);border-color:var(--j-accent);color:var(--j-accent)}
.jd .jd-preset.jd-preset-danger[aria-pressed="true"]{background:var(--j-bad-bg);border-color:var(--j-bad);color:var(--j-bad)}

.jd .jd-chip{display:inline-flex;align-items:center;height:26px;border-radius:6px;background:var(--j-soft);border:1px solid var(--j-border);font-size:12px;overflow:hidden}
.jd .jd-chip-main{border:0;background:transparent;height:100%;padding:0 8px;display:inline-flex;align-items:center;gap:5px;color:var(--j-text);white-space:nowrap}
.jd .jd-chip-main:hover:not(:disabled){background:var(--j-hover)}
.jd .jd-chip-label{color:var(--j-muted);font-weight:500}
.jd .jd-chip-val{font-weight:500;max-width:220px;overflow:hidden;text-overflow:ellipsis}
.jd .jd-chip-x{border:0;border-left:1px solid var(--j-border-soft);background:transparent;height:100%;width:22px;display:inline-grid;place-items:center;color:var(--j-muted);font-size:13px;line-height:1}
.jd .jd-chip-x:hover{background:var(--j-bad-bg);color:var(--j-bad)}

/* Floating Popovers (never push content) */
.jd .jd-anchor{position:relative;display:inline-flex;flex:none}
.jd .jd-popover{position:absolute;top:calc(100% + 6px);left:0;z-index:40;min-width:240px;max-width:340px;width:max-content;background:var(--j-bg);border:1px solid var(--j-border);border-radius:9px;box-shadow:var(--j-shadow);padding:10px;display:grid;gap:7px}
.jd .jd-popover-right{left:auto;right:0}
.jd .jd-popover-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px;font-weight:600;color:var(--j-text);padding-bottom:5px;border-bottom:1px solid var(--j-border-soft)}
.jd .jd-popover-input{width:100%;height:29px;padding:0 9px;border-radius:6px;border:1px solid var(--j-border-strong);background:var(--j-bg);font-size:12.5px}
.jd .jd-popover-list{display:grid;gap:2px;max-height:360px;overflow-y:auto}
.jd .jd-pop-opt{width:100%;border:0;background:transparent;border-radius:6px;padding:5px 8px;text-align:left;display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12.5px}
.jd .jd-pop-opt:hover,.jd .jd-pop-opt.jd-focused{background:var(--j-hover)}
.jd .jd-pop-opt[aria-selected="true"]{background:var(--j-accent-bg);color:var(--j-accent);font-weight:500}
.jd .jd-pop-person{display:flex;align-items:center;gap:8px;min-width:0}
.jd .jd-pop-meta{display:grid;line-height:1.25;min-width:0}
.jd .jd-pop-meta small{font-family:var(--font-family-mono,monospace);font-size:11px;color:var(--j-muted);font-weight:400}
.jd .jd-pop-section{font-size:11px;font-weight:600;color:var(--j-subtle);padding:4px 6px 2px}
.jd .jd-pop-sep{border-top:1px solid var(--j-border-soft);padding-top:7px}
.jd .jd-pop-col{display:flex;align-items:center;gap:8px;padding:3px 6px;border-radius:5px;font-size:12.5px;cursor:pointer;white-space:nowrap}
.jd .jd-pop-col:hover{background:var(--j-hover)}
.jd .jd-pop-col input{accent-color:var(--j-accent);margin:0}
.jd .jd-pop-date-grid{display:grid;gap:6px;padding-top:4px;border-top:1px solid var(--j-border-soft)}
.jd .jd-pop-date-grid label{display:grid;gap:2px;font-size:11.5px;color:var(--j-muted)}
.jd .jd-pop-date-grid input[type="date"]{height:28px;padding:0 8px;border-radius:6px;border:1px solid var(--j-border-strong);background:var(--j-bg);font-size:12px}
.jd .jd-pop-view-row{display:flex;align-items:center;gap:4px}
.jd .jd-pop-view-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:210px}
.jd .jd-pop-hint{font-size:11px;color:var(--j-subtle)}

/* JQL mode box (fixed footer height guarantees dy=0 when error toggles) */
.jd .jd-jql-box{display:grid;gap:6px;background:var(--j-soft);border:1px solid var(--j-border);border-radius:8px;padding:9px 11px}
.jd .jd-jql-box textarea{width:100%;height:56px;min-height:56px;resize:vertical;border-radius:6px;border:1px solid var(--j-border-strong);background:var(--j-bg);padding:7px 9px;font-family:var(--font-family-mono,monospace);font-size:12.5px;line-height:1.45}
.jd .jd-jql-footer{display:flex;align-items:center;justify-content:space-between;gap:10px;height:26px;min-height:26px;overflow:hidden}
.jd .jd-jql-msg{font-size:12px;color:var(--j-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.jd .jd-jql-err{font-size:12px;color:var(--j-bad);background:var(--j-bad-bg);border:1px solid color-mix(in srgb,var(--j-bad) 28%,transparent);padding:2px 8px;border-radius:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.jd .jd-jql-preview{font-family:var(--font-family-mono,monospace);font-size:12px;color:var(--j-muted);background:var(--j-soft);border:1px solid var(--j-border-soft);border-radius:6px;padding:6px 10px;white-space:pre-wrap;word-break:break-word}

/* Fixed-height status bar so async responses never shift layout */
.jd .jd-status-strip{height:20px;line-height:20px;font-size:12px;color:var(--j-muted);display:flex;align-items:center;justify-content:space-between;gap:8px;overflow:hidden}

/* Overview (tuned for clean 1920x1080 single-screen fit) */
.jd .jd-metrics{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));overflow:hidden}
.jd .jd-kpi-btn{position:relative;border:0;border-inline-end:1px solid var(--j-border-soft);background:transparent;padding:9px 12px;text-align:left;display:grid;gap:2px;transition:background 110ms}
.jd .jd-kpi-btn:last-child{border-inline-end:0}
.jd .jd-kpi-btn:hover,.jd .jd-kpi-btn:focus-visible{background:var(--j-soft)}
.jd .jd-kpi-label{font-size:11.5px;color:var(--j-muted);display:flex;align-items:center;justify-content:space-between;gap:4px;white-space:nowrap}
.jd .jd-kpi-arrow{opacity:0.32;font-size:11px;color:var(--j-accent);transition:opacity 110ms,transform 110ms}
.jd .jd-kpi-btn:hover .jd-kpi-arrow,.jd .jd-kpi-btn:focus-visible .jd-kpi-arrow{opacity:1;transform:translate(1px,-1px)}
.jd .jd-kpi-val{font-size:21px;font-weight:650;letter-spacing:-0.02em;line-height:1.15;white-space:nowrap}

.jd .jd-hero{display:grid;grid-template-columns:minmax(0,1.65fr) minmax(0,1fr);gap:10px}
.jd .jd-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:8px;margin-bottom:8px}
.jd .jd-card-head h3{font-size:14px;font-weight:600;line-height:1.3}
.jd .jd-card-sub{font-size:11.5px;color:var(--j-muted);margin-top:1px}

/* Issue Trend Chart with Y-axis ticks & hover guide */
.jd .jd-legend{display:flex;align-items:center;gap:10px;font-size:11.5px;color:var(--j-muted);white-space:nowrap}
.jd .jd-legend-dot{width:8px;height:8px;border-radius:50%;display:inline-block;margin-right:4px}
.jd .jd-chart-wrap{position:relative;height:166px;display:grid;grid-template-columns:30px 1fr;gap:6px}
.jd .jd-chart-yaxis{display:flex;flex-direction:column;justify-content:space-between;align-items:flex-end;height:144px;padding:1px 2px 0 0;font-size:11px;color:var(--j-subtle)}
.jd .jd-chart-plot{position:relative;height:166px;min-width:0}
.jd .jd-chart-svgbox{position:relative;height:144px;width:100%}
.jd .jd-chart-svgbox svg{position:absolute;inset:0;width:100%;height:100%;display:block;overflow:visible}
.jd .jd-chart-dot{position:absolute;width:8px;height:8px;border-radius:50%;background:var(--j-bg);border:2px solid var(--j-accent);transform:translate(-50%,-50%);pointer-events:none}
.jd .jd-chart-dot.jd-dot-done{border-color:var(--j-success)}
.jd .jd-chart-xcols{position:absolute;top:0;left:0;right:0;height:166px;display:flex}
.jd .jd-chart-col{flex:1;min-width:0;border:0;background:transparent;padding:0;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;position:relative}
.jd .jd-chart-col:hover,.jd .jd-chart-col:focus-visible{background:color-mix(in srgb,var(--j-accent) 6%,transparent);border-radius:6px}
.jd .jd-chart-xlabel{font-size:11px;color:var(--j-muted);height:20px;line-height:20px;white-space:nowrap}
.jd .jd-chart-guide{position:absolute;top:0;bottom:22px;left:50%;width:1px;border-left:1px dashed var(--j-border-strong);opacity:0;pointer-events:none}
.jd .jd-chart-col:hover .jd-chart-guide,.jd .jd-chart-col:focus-visible .jd-chart-guide{opacity:1}
.jd .jd-chart-tip{position:absolute;top:6px;left:50%;transform:translateX(-50%);background:var(--j-bg);border:1px solid var(--j-border);border-radius:7px;padding:5px 8px;box-shadow:var(--j-shadow);font-size:11.5px;white-space:nowrap;pointer-events:none;z-index:5;text-align:left}

/* Due in 7 days */
.jd .jd-due-list{display:grid}
.jd .jd-due-item{width:100%;border:0;border-bottom:1px solid var(--j-border-soft);background:transparent;padding:7px 6px;margin:0 -6px;border-radius:6px;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left}
.jd .jd-due-item:last-of-type{border-bottom:0}
.jd .jd-due-item:hover{background:var(--j-soft)}
.jd .jd-due-main{display:grid;gap:1px;min-width:0}
.jd .jd-due-summary{font-size:12.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.jd .jd-due-right{display:flex;align-items:center;gap:6px;flex:none}
.jd .jd-due-tag{font-size:11px;font-weight:500;padding:2px 7px;border-radius:5px;background:var(--j-muted-bg);color:var(--j-muted);white-space:nowrap}
.jd .jd-due-tag.jd-due-soon{background:var(--j-warn-bg);color:var(--j-warn)}
.jd .jd-due-tag.jd-due-overdue{background:var(--j-bad-bg);color:var(--j-bad)}

/* Distributions (4 cards) */
.jd .jd-dist{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
.jd .jd-bars{display:grid;gap:2px}
.jd .jd-barrow{border:0;background:transparent;border-radius:5px;padding:3px 6px;margin:0 -6px;display:grid;grid-template-columns:minmax(0,1.65fr) minmax(28px,0.75fr) 24px;align-items:center;gap:6px;text-align:left;font-size:12px}
.jd .jd-barrow:hover:not(:disabled){background:var(--j-soft)}
.jd .jd-bar-name{display:flex;align-items:baseline;gap:5px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.jd .jd-bar-subid{font-family:var(--font-family-mono,monospace);font-size:10.5px;color:var(--j-subtle);flex:none}
.jd .jd-bar{display:block;height:6px;border-radius:99px;background:var(--j-muted-bg);overflow:hidden}
.jd .jd-bar span{display:block;height:100%;border-radius:99px;background:var(--j-accent)}
.jd .jd-bar-count{font-size:11.5px;font-weight:600;text-align:right;white-space:nowrap}

/* Recently Updated single-line footer */
.jd .jd-recent{padding:8px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.jd .jd-recent-items{display:flex;align-items:center;gap:10px;flex-wrap:wrap;min-width:0;flex:1}
.jd .jd-recent-link{border:0;background:transparent;padding:3px 6px;border-radius:6px;display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--j-text);max-width:410px;min-width:0}
.jd .jd-recent-link:hover{background:var(--j-soft)}
.jd .jd-recent-link span:last-child{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}

/* Workspace Split (Main + Resizable Detail Panel) */
.jd .jd-work-split{display:flex;align-items:stretch;gap:0;min-width:0}
.jd .jd-work-main{flex:1 1 0;min-width:0;display:grid;gap:10px;align-content:start}
/* Issues and Board end at the bottom of the window: the table or the lanes scroll inside, the page does not. */
.jd .jd-work-split.jd-fit{height:var(--jd-fit)}
.jd .jd-fit .jd-work-main{display:flex;flex-direction:column;min-height:0}
.jd .jd-fit .jd-work-main>*{flex:none}
/* The frame keeps its size whatever the number of results, so the page controls under it stay where they are. */
.jd .jd-fit .jd-work-main>.jd-table-card,.jd .jd-fit .jd-work-main>.jd-board{flex:1 1 auto;min-height:0}
.jd .jd-table-empty{flex:1 1 auto;display:grid;place-items:center;padding:24px}
/* Earlier results stay while the next ones load. The delay keeps a quick answer from flickering. */
.jd .jd-busy{opacity:0.55;transition:opacity 120ms linear 150ms}
.jd .jd-split-handle{width:12px;flex:none;cursor:col-resize;display:grid;place-items:center;position:relative;user-select:none}
.jd .jd-split-handle::after{content:"";width:2px;height:42px;border-radius:2px;background:var(--j-border);transition:background 110ms,height 110ms}
.jd .jd-split-handle:hover::after,.jd .jd-split-handle:focus-visible::after,.jd .jd-split-handle.jd-dragging::after{background:var(--j-accent);height:64px}

/* Issue Table */
.jd .jd-table-head{display:flex;align-items:center;justify-content:space-between;gap:10px;min-height:30px;flex-wrap:wrap}
.jd .jd-table-count{display:flex;align-items:baseline;gap:6px;white-space:nowrap}
.jd .jd-table-count h3{font-size:13.5px;font-weight:600}
.jd .jd-table-card{overflow:hidden;display:flex;flex-direction:column}
.jd .jd-table-viewport{overflow:auto;flex:1 1 auto;min-height:0}
.jd table.jd-table{border-collapse:separate;border-spacing:0;width:100%;font-size:13px;text-align:left}
.jd .jd-table th,.jd .jd-table td{padding:8px 11px;border-bottom:1px solid var(--j-border-soft);white-space:nowrap;vertical-align:middle}
.jd .jd-table.jd-compact td{padding-top:4px;padding-bottom:4px}
.jd .jd-table th{position:sticky;top:0;z-index:2;background:var(--j-soft);font-size:12px;font-weight:600;color:var(--j-muted);user-select:none}
.jd .jd-th-inner{position:relative;display:flex;align-items:center;justify-content:space-between;gap:4px}
.jd .jd-th-sort{border:0;background:transparent;padding:0;font-weight:600;color:inherit;display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.jd .jd-th-sort:hover{color:var(--j-text)}
.jd .jd-col-resizer{position:absolute;right:-11px;top:-8px;bottom:-8px;width:8px;cursor:col-resize;border:0;background:transparent;padding:0}
.jd .jd-col-resizer:hover,.jd .jd-col-resizer:focus-visible{background:color-mix(in srgb,var(--j-accent) 40%,transparent)}
.jd .jd-table tbody tr{cursor:pointer;transition:background 80ms;scroll-margin-top:36px}
.jd .jd-table tbody tr:hover{background:var(--j-soft)}
.jd .jd-table tbody tr[aria-selected="true"]{background:var(--j-accent-bg)}
.jd .jd-table td.jd-summary-cell{max-width:420px;overflow:hidden;text-overflow:ellipsis}
.jd .jd-row-link{border:0;background:transparent;padding:0;text-align:left;color:inherit;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block;vertical-align:middle}
.jd .jd-key-cell{display:inline-flex;align-items:center;gap:4px}
.jd .jd-copy-mini{border:0;background:transparent;width:20px;height:20px;border-radius:4px;display:inline-grid;place-items:center;color:var(--j-subtle);opacity:0;transition:opacity 100ms,background 100ms}
.jd .jd-table tbody tr:hover .jd-copy-mini,.jd .jd-copy-mini:focus-visible{opacity:1}
.jd .jd-copy-mini:hover{background:var(--j-hover);color:var(--j-text)}
.jd .jd-ext-link{color:var(--j-muted);text-decoration:none;padding:2px 4px;border-radius:4px;display:inline-block}
.jd .jd-ext-link:hover{background:var(--j-hover);color:var(--j-accent)}
.jd .jd-pagination{flex:none;padding:7px 12px;border-top:1px solid var(--j-border-soft);display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--j-muted)}

/* Actor: NEVER wraps into two lines */
.jd .jd-actor{display:inline-flex;align-items:center;gap:7px;flex-wrap:nowrap;white-space:nowrap;min-width:0}
.jd .jd-actor-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.jd .jd-avatar{width:22px;height:22px;border-radius:50%;background:var(--j-accent-bg);color:var(--j-accent);font-size:10.5px;font-weight:650;display:inline-grid;place-items:center;flex:none}
.jd .jd-avatar-sm{width:20px;height:20px;font-size:10px}

/* Status & Priority Badges */
.jd .jd-status{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:99px;font-size:12px;font-weight:500;background:var(--j-muted-bg);color:var(--j-muted);white-space:nowrap}
.jd .jd-sdot{width:6px;height:6px;border-radius:50%;background:var(--j-subtle);flex:none}
.jd .jd-status.jd-st-done{background:var(--j-success-bg);color:var(--j-success)}
.jd .jd-status.jd-st-done .jd-sdot{background:var(--j-success)}
.jd .jd-status.jd-st-progress{background:var(--j-accent-bg);color:var(--j-accent)}
.jd .jd-status.jd-st-progress .jd-sdot{background:var(--j-accent)}

.jd .jd-prio{font-size:12px;font-weight:500;display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.jd .jd-prio-critical{color:var(--j-bad)}
.jd .jd-prio-high{color:var(--j-warn)}
.jd .jd-prio-medium{color:var(--j-muted)}
.jd .jd-prio-low,.jd .jd-prio-lowest{color:var(--j-subtle)}

/* Board View */
.jd .jd-board{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(250px,1fr);grid-template-rows:minmax(0,1fr);gap:10px;overflow-x:auto;padding-bottom:4px}
.jd .jd-lane{background:var(--j-soft);border:1px solid var(--j-border-soft);border-radius:9px;padding:9px;display:flex;flex-direction:column;gap:8px;min-height:0}
.jd .jd-lane-head{display:flex;align-items:center;justify-content:space-between;padding:0 2px 2px;flex:none}
.jd .jd-lane-head h4{font-size:12.5px;font-weight:600;display:flex;align-items:center;gap:6px}
.jd .jd-lane-cards{display:grid;gap:7px;overflow-y:auto;padding-right:2px;align-content:start}
.jd .jd-ticket{width:100%;border:1px solid var(--j-border);border-radius:8px;background:var(--j-bg);padding:9px 10px;text-align:left;display:grid;gap:6px;transition:border-color 110ms,box-shadow 110ms}
.jd .jd-ticket:hover{border-color:var(--j-border-strong)}
.jd .jd-ticket[aria-selected="true"]{border-color:var(--j-accent);background:var(--j-accent-bg)}
.jd .jd-ticket-top,.jd .jd-ticket-foot{display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:11.5px;color:var(--j-muted)}
.jd .jd-ticket-title{font-size:12.5px;font-weight:500;line-height:1.38;color:var(--j-text);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}

/* Right Detail Panel (stable height, internal scroll, pre-wrap prose, left-aligned relations) */
.jd .jd-detail-panel{flex:0 0 auto;min-width:320px;max-width:640px;height:var(--jd-fit);display:flex;flex-direction:column;overflow:hidden}
.jd .jd-detail-top{padding:11px 14px 9px;border-bottom:1px solid var(--j-border-soft);display:grid;gap:7px;flex:none}
.jd .jd-detail-bar{display:flex;align-items:center;justify-content:space-between;gap:6px}
.jd .jd-detail-title{font-size:15px;font-weight:600;line-height:1.35}
.jd .jd-detail-tabs{display:flex;gap:2px;padding:0 12px;border-bottom:1px solid var(--j-border-soft);flex:none}
.jd .jd-detail-tabs button{border:0;background:transparent;padding:7px 9px;font-size:12.5px;font-weight:500;color:var(--j-muted);border-bottom:2px solid transparent;margin-bottom:-1px;display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.jd .jd-detail-tabs button[aria-selected="true"]{color:var(--j-accent);border-bottom-color:var(--j-accent);font-weight:600}
.jd .jd-detail-body{flex:1;overflow-y:auto;scrollbar-gutter:stable;padding:12px 14px;display:grid;gap:12px;align-content:start}
.jd .jd-meta-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:9px 12px;margin:0}
.jd .jd-meta-grid dt{font-size:11.5px;color:var(--j-subtle);margin-bottom:2px}
.jd .jd-meta-grid dd{margin:0;font-size:12.5px;color:var(--j-text)}
.jd .jd-detail-sec{border-top:1px solid var(--j-border-soft);padding-top:10px;display:grid;gap:7px}
.jd .jd-detail-sec h4{font-size:12px;font-weight:600;color:var(--j-muted)}
.jd .jd-prose{margin:0;font-size:12.5px;line-height:1.6;white-space:pre-wrap;word-break:break-word;color:var(--j-text)}
.jd .jd-labels{display:flex;flex-wrap:wrap;gap:5px}
.jd .jd-label-pill{font-size:11.5px;padding:2px 8px;border-radius:5px;background:var(--j-muted-bg);color:var(--j-muted)}
.jd .jd-rel-list{display:grid;gap:5px}
.jd .jd-rel-item{width:100%;border:1px solid var(--j-border-soft);background:var(--j-soft);border-radius:6px;padding:7px 10px;display:flex;align-items:center;justify-content:space-between;gap:8px;text-align:left;font-size:12.5px;color:var(--j-text);text-decoration:none}
.jd .jd-rel-item:hover{background:var(--j-hover);border-color:var(--j-border)}
.jd .jd-rel-left{display:flex;align-items:center;gap:7px;min-width:0}
.jd .jd-rel-summary{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.jd .jd-rel-role{font-size:11px;color:var(--j-subtle);flex:none}
.jd .jd-comment-card{background:var(--j-soft);border:1px solid var(--j-border-soft);border-radius:7px;padding:9px 11px;display:grid;gap:6px}
.jd .jd-comment-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;color:var(--j-muted)}
.jd .jd-attach-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--j-border-soft);border-radius:7px;font-size:12.5px}
.jd .jd-attach-meta{display:grid;line-height:1.3;min-width:0}
.jd .jd-attach-meta strong{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.jd .jd-attach-meta small{font-size:11.5px;color:var(--j-subtle)}
.jd .jd-hist-row{display:grid;grid-template-columns:84px 1fr;gap:8px;font-size:12px;padding:6px 0;border-bottom:1px solid var(--j-border-soft)}
.jd .jd-hist-row:last-child{border-bottom:0}

/* Disconnected onboarding card */
.jd .jd-empty-connect{display:grid;place-items:center;min-height:460px;padding:24px}
.jd .jd-connect-card{width:min(450px,100%);padding:28px 26px;text-align:center;display:grid;gap:11px;justify-items:center}
.jd .jd-connect-icon{width:46px;height:46px;border-radius:12px;background:var(--j-accent-bg);color:var(--j-accent);display:grid;place-items:center}
.jd .jd-connect-card h3{font-size:16px;font-weight:600}
.jd .jd-connect-card p{font-size:13px;color:var(--j-muted);line-height:1.55}
.jd .jd-connect-actions{display:flex;gap:8px;margin-top:4px;flex-wrap:wrap;justify-content:center}

/* Fixed non-shifting toast */
.jd .jd-toast{position:fixed;bottom:20px;right:24px;z-index:60;background:var(--id-color-text,#20242c);color:var(--id-color-surface,#ffffff);padding:8px 13px;border-radius:8px;font-size:12.5px;box-shadow:var(--j-shadow);pointer-events:none}

@media(max-width:1180px){
  .jd .jd-dist{grid-template-columns:repeat(2,minmax(0,1fr))}
  .jd .jd-metrics{grid-template-columns:repeat(4,minmax(0,1fr))}
}
@media(max-width:900px){
  .jd .jd-hero{grid-template-columns:1fr}
  .jd .jd-work-split,.jd .jd-work-split.jd-fit{flex-direction:column;height:auto}
  .jd .jd-fit .jd-work-main{height:var(--jd-fit);flex:none}
  .jd .jd-detail-panel{width:100% !important;max-width:none;height:520px}
  .jd .jd-split-handle{display:none}
  .jd .jd-toolbar-main{flex-wrap:wrap}
}
`;
