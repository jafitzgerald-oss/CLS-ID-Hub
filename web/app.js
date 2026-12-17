(() => {
  const nativeFetch = window.fetch.bind(window);
  function isJetskiSidecar() {
    return Boolean(window.sidecar && window.sidecar.agent && window.sidecar.ui);
  }
  function fetch(url, options = {}) {
    if (
      window.sidecar &&
      typeof window.sidecar.fetch === "function" &&
      typeof url === "string" &&
      (url.startsWith("/api/") || url.startsWith("/_sidecar/"))
    ) {
      return window.sidecar.fetch(url, options);
    }
    return nativeFetch(url, options);
  }

  const GDOCS_CHECK_CLIENT_TIMEOUT_MS = 60000;
  const GDOCS_PROPOSE_CLIENT_TIMEOUT_MS = 60000;
  const GDOCS_SYNC_CLIENT_TIMEOUT_MS = 95000;

  const state = {
    courses: [],
    branch: "",
    desks: [],
    activeDesk: null,
    desksModalOpen: false,
    desksRemoteBranches: [],
    filterMode: "active", // "active" | "all"
    searchQuery: "",
    currentCourseCode: null,
    currentFilename: null,
    currentPageMtime: null,
    currentPageMtimeKey: "",
    homePeerReviews: [],
    lastHomeFocusRefreshAt: 0,
    sidebarOpen: true,
    sidebarOpenBeforeSplit: true,
    sidebarAutoCollapsed: false,
    splitOpen: window.localStorage.getItem("crh-split-open") === "true",
    splitLeftMode: window.localStorage.getItem("crh-split-left-mode") === "github" ? "github" : "markdown", // "markdown" | "github"
    gitCompare: {
      ref: window.localStorage.getItem("crh-git-compare-ref") || "upstream",
      syncScroll: window.localStorage.getItem("crh-git-sync-scroll") !== "false",
      info: null,
      fetchSeq: 0,
      loadedUrl: "",
      anchors: [],
      detachFns: [],
      lockTarget: null,
      lockUntil: 0,
      rafId: 0,
    },
    splitRatio: (() => {
      const n = parseFloat(window.localStorage.getItem("crh-split-ratio") || "50");
      return Number.isFinite(n) ? Math.min(78, Math.max(22, n)) : 50;
    })(),
    currentMarkdownFile: "",
    manualMarkdownOverride: false,
    markdownData: null,
    mdComponentAnnotations: [],
    mdSyncing: false,
    mdSyncState: null, // { kind: "synced"|"syncing"|"warning"|"error", text, sync? }
    markdownFetchSeq: 0,
    gdocsCheckSeq: 0,
    gdocsChecking: false,
    gdocsSyncing: false,
    gdocsOpKind: "",          // "" | "check" | "sync"
    gdocsOpController: null,  // active AbortController for Notification check/sync/retry
    gdocsOpAbortReason: "",   // "" | "user" | "timeout" | "nav"
    gdocsOpTimeoutSec: 0,
    gdocsOpStartedAt: 0,
    gdocsOpElapsedTimer: null,
    gdocsOpTimeoutTimer: null,
    gdocsCheck: null, // { courseCode, mdFile, htmlFile, result }
    gdocsReview: null, // { courseCode, mdFile, htmlFile, check, markdown, html, changes, activeIdx, applying }
    lastGdocsCheckAt: 0,
    notifOpen: false,
    gdocsNotif: {
      checking: false,
      loaded: false,
      lastCheckedAt: "",
      checkedTabsCount: 0,
      coursesChecked: 0,
      error: "",
      items: [],
      pollTimer: null,
      manualToastPending: false,
    },
    homeNotif: {
      open: false,
    },
    autostart: {
      open: false,
      loading: false,
      saving: false,
      verifying: false,
      data: null,
      error: "",
    },
    backup: {
      loading: false,
      running: false,
      togglingTimer: false,
      data: null,
      error: "",
    },
    openTopbarMenu: "", // "" | "edit" | "review" | "publish"
    blueprint: {
      open: false,
      courseCode: null,
      returnFilename: "",
      config: null,
      scan: null,
      tabs: [],
      loading: false,
      scanning: false,
      loadingTabs: false,
      statusFilter: "pending", // "pending" | "accepted" | "rejected" | "all"
      modeFilter: "all",       // "all" | "diff" | "queue"
      pageFilter: "all",       // "all" | <page_filename>
    },
    htmlEditOpen: false,
    htmlData: null,
    htmlDraft: "",
    htmlFetchSeq: 0,
    quickEditOpen: false,
    inlineEdits: new Map(), // key -> { id, el, oldText, newText, originalHtml, sectionHeading, tagName }
    swapDrawerOpen: false,
    swapPickMode: false,
    swapTab: "live", // "live" | "catalog"
    componentRegistry: null,
    swapSession: null, // { currentEl, origOuterHtml, elementId, tagName, sectionHeading, visibleText, detectedComponent, activeTargetId, lastPreview, loading }
    catalogModalWidget: null,
    reviewDrawerOpen: false,
    reviewPickMode: false,
    reviewStatusFilter: "open", // "open" | "resolved"
    reviewScopeFilter: "course", // "page" | "course"
    reviewsData: null,
    reviewCaptured: null, // { sectionHeading, quotedText, targetSummary }
    courseMap: {
      courseCode: null,
      draft: null,
      config: null,
      sheets: [],
      workbookTitle: "",
      loading: false,
      loadingTabs: false,
      pushing: false,
    },
    workTracker: {
      loaded: false,
      loading: false,
      viewMode: window.localStorage.getItem("crh-wt-view") === "jobs" ? "jobs" : "focus", // "focus" | "jobs"
      deskScope: window.localStorage.getItem("crh-wt-desk-scope") === "all" ? "all" : "active", // "active" | "all"
      statusFilter: "active", // "active" | "paused" | "closed" | "all"
      trackerFile: "",
      lastFetchedAt: 0,
      lastPayloadSig: "",
      summary: { total_jobs: 0, active_jobs: 0, paused_jobs: 0, closed_jobs: 0, open_tasks: 0, done_tasks: 0, course_queue_open: 0 },
      jobs: [],
      expandedCompleted: new Set(),
      editingJobId: null,
      activeDrawer: null, // { jobId, taskId }
      sendingToJetski: false,
      gdocsCompare: null,
      docPreview: null,
    },
    githubPublish: {
      open: false,
      courseCode: "",
      data: null,
      loading: false,
      pushing: false,
      checkingGdocs: false,
      selectedFiles: new Set(),
      selectedBase: "",
      commitMessage: "",
      commitMessageDirty: false,
      prTitle: "",
      prTitleDirty: false,
      feedback: null, // { kind: "ok"|"error"|"warn", text: "" }
    },
    driveFolder: {
      open: false,
      courseCode: "",
      data: null,
      loading: false,
      saving: false,
      creatingLocal: false,
      scanning: false,
      linkingDocId: "",
      scan: null,
      status: null, // { kind: "ok"|"error", text: "" }
    },
    componentUpdates: {
      checking: false,
      data: null,
      error: "",
      pollTimer: null,
      manualToastPending: false,
      modalOpen: false,
      selectedRef: "",
      diffCache: {},
      loadingDiff: false,
    },
    diffContext: null,
    conflictContext: null,
    viewerSyncError: null, // { courseCode, mdFile, htmlFile, message, reason, docUrl, tabLabel, sync }
    findState: {
      html: { query: "", matches: [], index: -1 },
    },
    toastTimer: null,
    toastDuration: 2400,
    toastHoverBound: false,
  };

  const els = {
    homeView: document.getElementById("home-view"),
    viewerView: document.getElementById("viewer-view"),
    blueprintView: document.getElementById("blueprint-view"),
    autostartWrap: document.getElementById("autostart-wrap"),
    autostartBtn: document.getElementById("autostart-btn"),
    autostartBtnDot: document.getElementById("autostart-btn-dot"),
    autostartBtnLabel: document.getElementById("autostart-btn-label"),
    autostartPopover: document.getElementById("autostart-popover"),
    autostartCloseBtn: document.getElementById("autostart-close-btn"),
    autostartUrlCode: document.getElementById("autostart-url-code"),
    autostartSwitch: document.getElementById("autostart-switch"),
    autostartNotice: document.getElementById("autostart-notice"),
    autostartServerDot: document.getElementById("autostart-server-dot"),
    autostartServerText: document.getElementById("autostart-server-text"),
    autostartVerifyBtn: document.getElementById("autostart-verify-btn"),
    autostartLayersCount: document.getElementById("autostart-layers-count"),
    autostartLayersList: document.getElementById("autostart-layers-list"),
    backupRepoLink: document.getElementById("backup-repo-link"),
    backupStatusDot: document.getElementById("backup-status-dot"),
    backupStatusText: document.getElementById("backup-status-text"),
    backupMetaText: document.getElementById("backup-meta-text"),
    backupNowBtn: document.getElementById("backup-now-btn"),
    backupNotice: document.getElementById("backup-notice"),
    backupTimerDetail: document.getElementById("backup-timer-detail"),
    backupTimerSwitch: document.getElementById("backup-timer-switch"),
    homeNotifWrap: document.getElementById("home-notif-wrap"),
    homeCheckDocsBtn: document.getElementById("home-check-docs-btn"),
    homeCheckDocsLabel: document.getElementById("home-check-docs-label"),
    viewerCheckDocsBtn: document.getElementById("viewer-check-docs-btn"),
    viewerCheckDocsLabel: document.getElementById("viewer-check-docs-label"),
    homeNotifBellBtn: document.getElementById("home-notif-bell-btn"),
    homeNotifBellBadge: document.getElementById("home-notif-bell-badge"),
    homeNotifPopover: document.getElementById("home-notif-popover"),
    homeNotifPopoverClose: document.getElementById("home-notif-popover-close"),
    homeNotifCoursesCard: document.getElementById("home-notif-courses-card"),
    homeNotifCoursesDot: document.getElementById("home-notif-courses-dot"),
    homeNotifCoursesPill: document.getElementById("home-notif-courses-pill"),
    homeNotifCoursesText: document.getElementById("home-notif-courses-text"),
    homeNotifCoursesList: document.getElementById("home-notif-courses-list"),
    homeNotifGdocsCard: document.getElementById("home-notif-gdocs-card"),
    homeNotifGdocsDot: document.getElementById("home-notif-gdocs-dot"),
    homeNotifGdocsPill: document.getElementById("home-notif-gdocs-pill"),
    homeNotifGdocsText: document.getElementById("home-notif-gdocs-text"),
    homeNotifGdocsList: document.getElementById("home-notif-gdocs-list"),
    homeNotifGdocsCheckBtn: document.getElementById("home-notif-gdocs-check-btn"),
    homeNotifComponentsCard: document.getElementById("home-notif-components-card"),
    homeNotifComponentsDot: document.getElementById("home-notif-components-dot"),
    homeNotifComponentsPill: document.getElementById("home-notif-components-pill"),
    homeNotifComponentsText: document.getElementById("home-notif-components-text"),
    homeNotifComponentsList: document.getElementById("home-notif-components-list"),
    homeNotifComponentsViewBtn: document.getElementById("home-notif-components-view-btn"),
    homeNotifComponentsCheckBtn: document.getElementById("home-notif-components-check-btn"),
    homeNotifSystemCard: document.getElementById("home-notif-system-card"),
    homeNotifSystemDot: document.getElementById("home-notif-system-dot"),
    homeNotifSystemText: document.getElementById("home-notif-system-text"),
    homeNotifSystemOpenBtn: document.getElementById("home-notif-system-open-btn"),
    homeComponentsUpdateBanner: document.getElementById("home-components-update-banner"),
    homeCompBannerTitle: document.getElementById("home-comp-banner-title"),
    homeCompBannerText: document.getElementById("home-comp-banner-text"),
    homeCompBannerViewBtn: document.getElementById("home-comp-banner-view-btn"),
    homeCompBannerCopyBtn: document.getElementById("home-comp-banner-copy-btn"),
    homeCompBannerDismissBtn: document.getElementById("home-comp-banner-dismiss-btn"),
    compUpdatesModal: document.getElementById("comp-updates-modal"),
    compUpdModalSubtitle: document.getElementById("comp-upd-modal-subtitle"),
    compUpdRecheckBtn: document.getElementById("comp-upd-recheck-btn"),
    compUpdCloseBtn: document.getElementById("comp-upd-close-btn"),
    compUpdNotice: document.getElementById("comp-upd-notice"),
    compUpdBranchTabs: document.getElementById("comp-upd-branch-tabs"),
    compUpdCommitsCount: document.getElementById("comp-upd-commits-count"),
    compUpdCommitsList: document.getElementById("comp-upd-commits-list"),
    compUpdFilesCount: document.getElementById("comp-upd-files-count"),
    compUpdFilesList: document.getElementById("comp-upd-files-list"),
    compUpdLoadDiffBtn: document.getElementById("comp-upd-load-diff-btn"),
    compUpdDiffPre: document.getElementById("comp-upd-diff-pre"),
    compUpdDismissBtn: document.getElementById("comp-upd-dismiss-btn"),
    compUpdCopyPromptBtn: document.getElementById("comp-upd-copy-prompt-btn"),
    compUpdDoneBtn: document.getElementById("comp-upd-done-btn"),
    branchPill: document.getElementById("branch-pill"),
    branchName: document.getElementById("branch-name"),
    homeDeskSelect: document.getElementById("home-desk-select"),
    viewerDeskSelect: document.getElementById("viewer-desk-select"),
    homeManageDesksBtn: document.getElementById("home-manage-desks-btn"),
    desksModal: document.getElementById("desks-modal"),
    desksCloseBtn: document.getElementById("desks-close-btn"),
    desksDoneBtn: document.getElementById("desks-done-btn"),
    desksRefreshBtn: document.getElementById("desks-refresh-btn"),
    desksNotice: document.getElementById("desks-notice"),
    desksList: document.getElementById("desks-list"),
    desksNewBranch: document.getElementById("desks-new-branch"),
    desksBranchDatalist: document.getElementById("desks-branch-datalist"),
    desksNewFolder: document.getElementById("desks-new-folder"),
    desksCreateNewBranch: document.getElementById("desks-create-new-branch"),
    desksCreateBtn: document.getElementById("desks-create-btn"),
    refreshBtn: document.getElementById("refresh-btn"),
    courseSearch: document.getElementById("course-search"),
    featureBanner: document.getElementById("feature-banner"),
    bannerCode: document.getElementById("banner-code"),
    bannerDeskPill: document.getElementById("banner-desk-pill"),
    bannerTitle: document.getElementById("banner-title"),
    bannerDesc: document.getElementById("banner-desc"),
    bannerCtaBtn: document.getElementById("banner-cta-btn"),
    bannerPrLink: document.getElementById("banner-pr-link"),
    bannerPushBtn: document.getElementById("banner-push-btn"),
    bannerNewtabLink: document.getElementById("banner-newtab-link"),
    filterActiveBtn: document.getElementById("filter-active-btn"),
    filterAllBtn: document.getElementById("filter-all-btn"),
    activeCount: document.getElementById("active-count"),
    allCount: document.getElementById("all-count"),
    homeError: document.getElementById("home-error"),
    activeSection: document.getElementById("active-section"),
    activeSectionTitle: document.getElementById("active-section-title"),
    activeSectionHint: document.getElementById("active-section-hint"),
    activeGrid: document.getElementById("active-grid"),
    activeEmpty: document.getElementById("active-empty"),
    showAllFromEmpty: document.getElementById("show-all-from-empty"),
    homePeerReviewCount: document.getElementById("home-peer-review-count"),
    peerReviewsSection: document.getElementById("peer-reviews-section"),
    peerReviewsList: document.getElementById("peer-reviews-list"),
    pathsSection: document.getElementById("paths-section"),
    pathsGrid: document.getElementById("paths-grid"),
    otherSection: document.getElementById("other-section"),
    otherSectionHeading: document.getElementById("other-section-heading"),
    otherGrid: document.getElementById("other-grid"),
    allCoursesCta: document.getElementById("all-courses-cta"),
    expandAllBtn: document.getElementById("expand-all-btn"),
    expandAllCount: document.getElementById("expand-all-count"),

    backHomeBtn: document.getElementById("back-home-btn"),
    toggleSidebarBtn: document.getElementById("toggle-sidebar-btn"),
    viewerCourseCode: document.getElementById("viewer-course-code"),
    viewerCourseTitle: document.getElementById("viewer-course-title"),
    viewerStarBtn: document.getElementById("viewer-star-btn"),
    menuEditWrap: document.getElementById("menu-edit-wrap"),
    menuEditBtn: document.getElementById("menu-edit-btn"),
    menuEditDirtyDot: document.getElementById("menu-edit-dirty-dot"),
    menuEditPopover: document.getElementById("menu-edit-popover"),
    menuReviewWrap: document.getElementById("menu-review-wrap"),
    menuReviewBtn: document.getElementById("menu-review-btn"),
    menuReviewBadge: document.getElementById("menu-review-badge"),
    menuReviewPopover: document.getElementById("menu-review-popover"),
    menuBlueprintBtn: document.getElementById("menu-blueprint-btn"),
    menuPublishWrap: document.getElementById("menu-publish-wrap"),
    menuPublishBtn: document.getElementById("menu-publish-btn"),
    menuPublishPopover: document.getElementById("menu-publish-popover"),
    menuPublishPushBtn: document.getElementById("menu-publish-push-btn"),
    quickEditBtn: document.getElementById("quick-edit-btn"),
    quickEditDirtyDot: document.getElementById("quick-edit-dirty-dot"),
    swapCompBtn: document.getElementById("swap-comp-btn"),
    swapCompDirtyDot: document.getElementById("swap-comp-dirty-dot"),
    splitToggleBtn: document.getElementById("split-toggle-btn"),
    editHtmlBtn: document.getElementById("edit-html-btn"),
    editHtmlDirtyDot: document.getElementById("edit-html-dirty-dot"),
    notifBellBtn: document.getElementById("notif-bell-btn"),
    notifBellBadge: document.getElementById("notif-bell-badge"),
    notifPopover: document.getElementById("notif-popover"),
    notifPopoverClose: document.getElementById("notif-popover-close"),
    notifGdocsCard: document.getElementById("notif-gdocs-card"),
    notifGdocsDot: document.getElementById("notif-gdocs-dot"),
    notifGdocsOpenLink: document.getElementById("notif-gdocs-open-link"),
    notifGdocsText: document.getElementById("notif-gdocs-text"),
    notifGdocsBaselineNote: document.getElementById("notif-gdocs-baseline-note"),
    notifGdocsOtherList: document.getElementById("notif-gdocs-other-list"),
    notifGdocsCheckBtn: document.getElementById("notif-gdocs-check-btn"),
    notifGdocsSyncBtn: document.getElementById("notif-gdocs-sync-btn"),
    notifGdocsCancelBtn: document.getElementById("notif-gdocs-cancel-btn"),
    notifDriveOpenLink: document.getElementById("notif-drive-open-link"),
    notifDriveConfigBtn: document.getElementById("notif-drive-config-btn"),
    notifBpCard: document.getElementById("notif-bp-card"),
    notifBpDot: document.getElementById("notif-bp-dot"),
    notifBpPill: document.getElementById("notif-bp-pill"),
    notifBpText: document.getElementById("notif-bp-text"),
    notifBpPreview: document.getElementById("notif-bp-preview"),
    notifBpScanBtn: document.getElementById("notif-bp-scan-btn"),
    notifBpOpenBtn: document.getElementById("notif-bp-open-btn"),
    bpBackBtn: document.getElementById("bp-back-btn"),
    bpBackLabel: document.getElementById("bp-back-label"),
    bpCourseTitle: document.getElementById("bp-course-title"),
    bpCourseCode: document.getElementById("bp-course-code"),
    bpScanBtn: document.getElementById("bp-scan-btn"),
    bpScanBtnLabel: document.getElementById("bp-scan-btn-label"),
    bpOpenDocLink: document.getElementById("bp-open-doc-link"),
    bpNewtabLink: document.getElementById("bp-newtab-link"),
    bpKpiPending: document.getElementById("bp-kpi-pending"),
    bpKpiAutosync: document.getElementById("bp-kpi-autosync"),
    bpKpiAccepted: document.getElementById("bp-kpi-accepted"),
    bpKpiRejected: document.getElementById("bp-kpi-rejected"),
    bpDocUrl: document.getElementById("bp-doc-url"),
    bpLoadTabsBtn: document.getElementById("bp-load-tabs-btn"),
    bpTabSelect: document.getElementById("bp-tab-select"),
    bpIncludeSubtabs: document.getElementById("bp-include-subtabs"),
    bpScanMeta: document.getElementById("bp-scan-meta"),
    bpStatusBanner: document.getElementById("bp-status-banner"),
    bpStatusText: document.getElementById("bp-status-text"),
    bpPageFiltersCard: document.getElementById("bp-page-filters-card"),
    bpPageFiltersList: document.getElementById("bp-page-filters-list"),
    bpMainHeading: document.getElementById("bp-main-heading"),
    bpFiltersBar: document.getElementById("bp-filters-bar"),
    bpFilterPending: document.getElementById("bp-filter-pending"),
    bpFilterAccepted: document.getElementById("bp-filter-accepted"),
    bpFilterRejected: document.getElementById("bp-filter-rejected"),
    bpFilterAll: document.getElementById("bp-filter-all"),
    bpModeAll: document.getElementById("bp-mode-all"),
    bpModeDiff: document.getElementById("bp-mode-diff"),
    bpModeQueue: document.getElementById("bp-mode-queue"),
    bpLoadingState: document.getElementById("bp-loading-state"),
    bpEmptyState: document.getElementById("bp-empty-state"),
    bpProposalsList: document.getElementById("bp-proposals-list"),
    bpPassedDetails: document.getElementById("bp-passed-details"),
    bpPassedCount: document.getElementById("bp-passed-count"),
    bpPassedList: document.getElementById("bp-passed-list"),
    bpFooterSummary: document.getElementById("bp-footer-summary"),
    reviewQueueBtn: document.getElementById("review-queue-btn"),
    reviewQueueBadge: document.getElementById("review-queue-badge"),
    courseMapBtn: document.getElementById("course-map-btn"),
    driveFolderMenuBtn: document.getElementById("drive-folder-menu-btn"),
    driveFolderMenuDesc: document.getElementById("drive-folder-menu-desc"),
    driveFolderModal: document.getElementById("drive-folder-modal"),
    dfModalSubtitle: document.getElementById("df-modal-subtitle"),
    dfOpenLink: document.getElementById("df-open-link"),
    dfModalClose: document.getElementById("df-modal-close"),
    dfUrlInput: document.getElementById("df-url-input"),
    dfSaveBtn: document.getElementById("df-save-btn"),
    dfRemoveBtn: document.getElementById("df-remove-btn"),
    dfStatusMsg: document.getElementById("df-status-msg"),
    dfLocalInfo: document.getElementById("df-local-info"),
    dfCreateLocalSection: document.getElementById("df-create-local-section"),
    dfTrackSelect: document.getElementById("df-track-select"),
    dfCustomTrackInput: document.getElementById("df-custom-track-input"),
    dfCreateLocalBtn: document.getElementById("df-create-local-btn"),
    dfScanSection: document.getElementById("df-scan-section"),
    dfScanHint: document.getElementById("df-scan-hint"),
    dfScanBtn: document.getElementById("df-scan-btn"),
    dfScanList: document.getElementById("df-scan-list"),
    dfDoneBtn: document.getElementById("df-done-btn"),
    githubPublishBtn: document.getElementById("github-publish-btn"),
    githubPublishBadge: document.getElementById("github-publish-badge"),
    prevPageBtn: document.getElementById("prev-page-btn"),
    nextPageBtn: document.getElementById("next-page-btn"),
    pagePosition: document.getElementById("page-position"),
    reloadPageBtn: document.getElementById("reload-page-btn"),
    openFullscreenLink: document.getElementById("open-fullscreen-link"),
    viewerSidebar: document.getElementById("viewer-sidebar"),
    sidebarMeta: document.getElementById("sidebar-meta"),
    pageNav: document.getElementById("page-nav"),
    splitWorkspace: document.getElementById("split-workspace"),
    markdownPane: document.getElementById("markdown-pane"),
    splitModeMd: document.getElementById("split-mode-md"),
    splitModeGit: document.getElementById("split-mode-git"),
    splitLeftLabel: document.getElementById("split-left-label"),
    mdControlsWrap: document.getElementById("md-controls-wrap"),
    gitOriginalWrap: document.getElementById("git-original-wrap"),
    gitRefSelect: document.getElementById("git-ref-select"),
    gitCompareStatus: document.getElementById("git-compare-status"),
    gitSyncScrollCb: document.getElementById("git-sync-scroll-cb"),
    gitOpenOriginalLink: document.getElementById("git-open-original-link"),
    gitOriginalShell: document.getElementById("git-original-shell"),
    gitOriginalFrame: document.getElementById("git-original-frame"),
    gitOriginalEmpty: document.getElementById("git-original-empty"),
    gitOriginalEmptyTitle: document.getElementById("git-original-empty-title"),
    gitOriginalEmptyText: document.getElementById("git-original-empty-text"),
    markdownFileSelect: document.getElementById("markdown-file-select"),
    markdownMetaText: document.getElementById("markdown-meta-text"),
    mdSyncStatus: document.getElementById("md-sync-status"),
    markdownMatchBtn: document.getElementById("markdown-match-btn"),
    mdGdocLink: document.getElementById("md-gdoc-link"),
    mdSyncBanner: document.getElementById("md-sync-banner"),
    mdSyncBannerText: document.getElementById("md-sync-banner-text"),
    mdSyncBannerActions: document.getElementById("md-sync-banner-actions"),
    mdGdocsReviewBar: document.getElementById("md-gdocs-review-bar"),
    mdGdocsReviewWho: document.getElementById("md-gdocs-review-who"),
    mdGdocsReviewWhen: document.getElementById("md-gdocs-review-when"),
    mdGdocsStepper: document.getElementById("md-gdocs-stepper"),
    mdGdocsPrevBtn: document.getElementById("md-gdocs-prev-btn"),
    mdGdocsPos: document.getElementById("md-gdocs-pos"),
    mdGdocsNextBtn: document.getElementById("md-gdocs-next-btn"),
    mdGdocsReviewDocLink: document.getElementById("md-gdocs-review-doc-link"),
    mdGdocsReviewNote: document.getElementById("md-gdocs-review-note"),
    mdGdocsApplyBtn: document.getElementById("md-gdocs-apply-btn"),
    mdGdocsCodeDiffBtn: document.getElementById("md-gdocs-code-diff-btn"),
    mdGdocsExitBtn: document.getElementById("md-gdocs-exit-btn"),
    markdownBody: document.getElementById("markdown-body"),
    markdownRendered: document.getElementById("markdown-rendered"),
    markdownEmpty: document.getElementById("markdown-empty"),
    splitDivider: document.getElementById("split-divider"),
    previewFrameShell: document.getElementById("preview-frame-shell"),
    splitRightHeader: document.getElementById("split-right-header"),
    splitRightTabs: document.getElementById("split-right-tabs"),
    splitRightBranch: document.getElementById("split-right-branch"),
    splitRightToolbar: document.getElementById("split-right-toolbar"),
    splitRightFilename: document.getElementById("split-right-filename"),
    splitRightStatus: document.getElementById("split-right-status"),
    splitRightDiffBtn: document.getElementById("split-right-diff-btn"),
    splitRightOpenLink: document.getElementById("split-right-open-link"),
    viewerSyncErrorBanner: document.getElementById("viewer-sync-error-banner"),
    viewerSyncErrorText: document.getElementById("viewer-sync-error-text"),
    viewerSyncErrorActions: document.getElementById("viewer-sync-error-actions"),
    quickEditBar: document.getElementById("quick-edit-bar"),
    quickEditBarText: document.getElementById("quick-edit-bar-text"),
    quickEditCountPill: document.getElementById("quick-edit-count-pill"),
    quickEditBoldBtn: document.getElementById("quick-edit-bold-btn"),
    quickEditLinkBtn: document.getElementById("quick-edit-link-btn"),
    quickEditLinkBtnLabel: document.getElementById("quick-edit-link-btn-label"),
    quickEditLinkPopover: document.getElementById("quick-edit-link-popover"),
    quickEditLinkForm: document.getElementById("quick-edit-link-form"),
    quickEditLinkText: document.getElementById("quick-edit-link-text"),
    quickEditLinkUrl: document.getElementById("quick-edit-link-url"),
    quickEditLinkError: document.getElementById("quick-edit-link-error"),
    quickEditLinkApply: document.getElementById("quick-edit-link-apply"),
    quickEditLinkRemove: document.getElementById("quick-edit-link-remove"),
    quickEditLinkCancel: document.getElementById("quick-edit-link-cancel"),
    quickEditRevertBtn: document.getElementById("quick-edit-revert-btn"),
    quickEditSaveBtn: document.getElementById("quick-edit-save-btn"),
    quickEditDoneBtn: document.getElementById("quick-edit-done-btn"),
    pickReviewBar: document.getElementById("pick-review-bar"),
    pickReviewCancelBtn: document.getElementById("pick-review-cancel-btn"),
    swapCompBar: document.getElementById("swap-comp-bar"),
    swapCompBarText: document.getElementById("swap-comp-bar-text"),
    swapCompExitBtn: document.getElementById("swap-comp-exit-btn"),
    htmlDraftBanner: document.getElementById("html-draft-banner"),
    htmlDraftBackBtn: document.getElementById("html-draft-back-btn"),
    htmlDraftRevertBtn: document.getElementById("html-draft-revert-btn"),
    htmlDraftSaveBtn: document.getElementById("html-draft-save-btn"),
    frameLoadingBar: document.getElementById("frame-loading-bar"),
    pageFrame: document.getElementById("page-frame"),
    htmlEditorPane: document.getElementById("html-editor-pane"),
    htmlEditorFilename: document.getElementById("html-editor-filename"),
    htmlUnsavedBadge: document.getElementById("html-unsaved-badge"),
    htmlPreviewBtn: document.getElementById("html-preview-btn"),
    htmlMetaText: document.getElementById("html-meta-text"),
    htmlFindInput: document.getElementById("html-find-input"),
    htmlFindCount: document.getElementById("html-find-count"),
    htmlFindPrev: document.getElementById("html-find-prev"),
    htmlFindNext: document.getElementById("html-find-next"),
    htmlRevertBtn: document.getElementById("html-revert-btn"),
    htmlSaveBtn: document.getElementById("html-save-btn"),
    htmlEditor: document.getElementById("html-editor"),
    reviewDrawer: document.getElementById("review-drawer"),
    reviewDrawerOpenPill: document.getElementById("review-drawer-open-pill"),
    reviewPickBtn: document.getElementById("review-pick-btn"),
    reviewDrawerClose: document.getElementById("review-drawer-close"),
    reviewStatusOpen: document.getElementById("review-status-open"),
    reviewStatusResolved: document.getElementById("review-status-resolved"),
    reviewScopePage: document.getElementById("review-scope-page"),
    reviewScopeCourse: document.getElementById("review-scope-course"),
    reviewComposerPage: document.getElementById("review-composer-page"),
    reviewCategorySelect: document.getElementById("review-category-select"),
    reviewCapturedContext: document.getElementById("review-captured-context"),
    reviewCapturedSection: document.getElementById("review-captured-section"),
    reviewClearContextBtn: document.getElementById("review-clear-context-btn"),
    reviewCapturedQuote: document.getElementById("review-captured-quote"),
    reviewNoteInput: document.getElementById("review-note-input"),
    reviewAddBtn: document.getElementById("review-add-btn"),
    reviewList: document.getElementById("review-list"),
    reviewStorageHint: document.getElementById("review-storage-hint"),
    copyJetskiPromptBtn: document.getElementById("copy-jetski-prompt-btn"),
    swapDrawer: document.getElementById("swap-drawer"),
    swapDrawerPickBtn: document.getElementById("swap-drawer-pick-btn"),
    swapDrawerClose: document.getElementById("swap-drawer-close"),
    swapTargetEmpty: document.getElementById("swap-target-empty"),
    swapTargetCard: document.getElementById("swap-target-card"),
    swapDetectedBadge: document.getElementById("swap-detected-badge"),
    swapRestoreOriginalBtn: document.getElementById("swap-restore-original-btn"),
    swapTargetTitle: document.getElementById("swap-target-title"),
    swapTargetSnippet: document.getElementById("swap-target-snippet"),
    swapTabLive: document.getElementById("swap-tab-live"),
    swapTabCatalog: document.getElementById("swap-tab-catalog"),
    swapPreviewNote: document.getElementById("swap-preview-note"),
    swapOptionsList: document.getElementById("swap-options-list"),
    swapResetBtn: document.getElementById("swap-reset-btn"),
    swapQueueBtn: document.getElementById("swap-queue-btn"),
    swapSaveBtn: document.getElementById("swap-save-btn"),
    catalogModal: document.getElementById("catalog-modal"),
    catalogModalTitle: document.getElementById("catalog-modal-title"),
    catalogModalSubtitle: document.getElementById("catalog-modal-subtitle"),
    catalogOpenFullLink: document.getElementById("catalog-open-full-link"),
    catalogModalClose: document.getElementById("catalog-modal-close"),
    catalogFrame: document.getElementById("catalog-frame"),
    catalogCancelBtn: document.getElementById("catalog-cancel-btn"),
    catalogQueueBtn: document.getElementById("catalog-queue-btn"),
    diffModal: document.getElementById("diff-modal"),
    diffModalTitle: document.getElementById("diff-modal-title"),
    diffModalSubtitle: document.getElementById("diff-modal-subtitle"),
    diffModalStats: document.getElementById("diff-modal-stats"),
    diffModalClose: document.getElementById("diff-modal-close"),
    diffFileTabs: document.getElementById("diff-file-tabs"),
    diffMatchNotes: document.getElementById("diff-match-notes"),
    diffModalBody: document.getElementById("diff-modal-body"),
    diffSaveSummary: document.getElementById("diff-save-summary"),
    diffModalError: document.getElementById("diff-modal-error"),
    diffCancelBtn: document.getElementById("diff-cancel-btn"),
    diffConfirmBtn: document.getElementById("diff-confirm-btn"),
    conflictModal: document.getElementById("conflict-modal"),
    conflictModalTitle: document.getElementById("conflict-modal-title"),
    conflictModalSubtitle: document.getElementById("conflict-modal-subtitle"),
    conflictModalClose: document.getElementById("conflict-modal-close"),
    conflictModalBody: document.getElementById("conflict-modal-body"),
    conflictModalError: document.getElementById("conflict-modal-error"),
    conflictModalActions: document.getElementById("conflict-modal-actions"),
    courseMapModal: document.getElementById("course-map-modal"),
    cmapModalTitle: document.getElementById("cmap-modal-title"),
    cmapModalSubtitle: document.getElementById("cmap-modal-subtitle"),
    cmapOpenSheetLink: document.getElementById("cmap-open-sheet-link"),
    cmapModalClose: document.getElementById("cmap-modal-close"),
    cmapModalBody: document.getElementById("cmap-modal-body"),
    cmapSheetUrl: document.getElementById("cmap-sheet-url"),
    cmapLoadTabsBtn: document.getElementById("cmap-load-tabs-btn"),
    cmapTargetSelect: document.getElementById("cmap-target-select"),
    cmapStatusBanner: document.getElementById("cmap-status-banner"),
    cmapStatusText: document.getElementById("cmap-status-text"),
    cmapStatusLink: document.getElementById("cmap-status-link"),
    cmapLoadingState: document.getElementById("cmap-loading-state"),
    cmapEditorContent: document.getElementById("cmap-editor-content"),
    cmapMetadataGrid: document.getElementById("cmap-metadata-grid"),
    cmapLinksGrid: document.getElementById("cmap-links-grid"),
    cmapAddObjectiveBtn: document.getElementById("cmap-add-objective-btn"),
    cmapObjectivesList: document.getElementById("cmap-objectives-list"),
    cmapSyncModBtn: document.getElementById("cmap-sync-mod-btn"),
    cmapRenumberBtn: document.getElementById("cmap-renumber-btn"),
    cmapAddItemBtn: document.getElementById("cmap-add-item-btn"),
    cmapModuleTitle: document.getElementById("cmap-module-title"),
    cmapModuleDesc: document.getElementById("cmap-module-desc"),
    cmapModObjCount: document.getElementById("cmap-mod-obj-count"),
    cmapModObjectivesList: document.getElementById("cmap-mod-objectives-list"),
    cmapAddModObjBtn: document.getElementById("cmap-add-mod-obj-btn"),
    cmapItemsTbody: document.getElementById("cmap-items-tbody"),
    cmapResetBtn: document.getElementById("cmap-reset-btn"),
    cmapCsvBtn: document.getElementById("cmap-csv-btn"),
    cmapFooterError: document.getElementById("cmap-footer-error"),
    cmapCancelBtn: document.getElementById("cmap-cancel-btn"),
    cmapPushBtn: document.getElementById("cmap-push-btn"),
    wtSection: document.getElementById("work-tracker-section"),
    wtSectionHint: document.getElementById("wt-section-hint"),
    wtScopeDesk: document.getElementById("wt-scope-desk"),
    wtScopeDeskLabel: document.getElementById("wt-scope-desk-label"),
    wtScopeAll: document.getElementById("wt-scope-all"),
    wtViewFocus: document.getElementById("wt-view-focus"),
    wtFocusCount: document.getElementById("wt-focus-count"),
    wtViewJobs: document.getElementById("wt-view-jobs"),
    wtJobsCount: document.getElementById("wt-jobs-count"),
    wtJobsFiltersWrap: document.getElementById("wt-jobs-filters-wrap"),
    wtFocusContainer: document.getElementById("wt-focus-container"),
    wtNewJobBtn: document.getElementById("wt-new-job-btn"),
    wtKpiActive: document.getElementById("wt-kpi-active"),
    wtKpiOpenTasks: document.getElementById("wt-kpi-open-tasks"),
    wtKpiPaused: document.getElementById("wt-kpi-paused"),
    wtKpiClosed: document.getElementById("wt-kpi-closed"),
    wtFilterActive: document.getElementById("wt-filter-active"),
    wtFilterPaused: document.getElementById("wt-filter-paused"),
    wtFilterClosed: document.getElementById("wt-filter-closed"),
    wtFilterAll: document.getElementById("wt-filter-all"),
    wtCountActive: document.getElementById("wt-count-active"),
    wtCountPaused: document.getElementById("wt-count-paused"),
    wtCountClosed: document.getElementById("wt-count-closed"),
    wtCountAll: document.getElementById("wt-count-all"),
    wtLiveQueuePill: document.getElementById("wt-live-queue-pill"),
    wtJobsGrid: document.getElementById("wt-jobs-grid"),
    wtEmpty: document.getElementById("wt-empty"),
    wtEmptyTitle: document.getElementById("wt-empty-title"),
    wtEmptyText: document.getElementById("wt-empty-text"),
    wtEmptyAddBtn: document.getElementById("wt-empty-add-btn"),
    jobModal: document.getElementById("job-modal"),
    jobModalTitle: document.getElementById("job-modal-title"),
    jobModalClose: document.getElementById("job-modal-close"),
    jobForm: document.getElementById("job-form"),
    jobTitleInput: document.getElementById("job-title-input"),
    jobCategorySelect: document.getElementById("job-category-select"),
    jobStatusSelect: document.getElementById("job-status-select"),
    jobCourseSelect: document.getElementById("job-course-select"),
    jobNotesInput: document.getElementById("job-notes-input"),
    jobLink1Label: document.getElementById("job-link1-label"),
    jobLink1Url: document.getElementById("job-link1-url"),
    jobLink2Label: document.getElementById("job-link2-label"),
    jobLink2Url: document.getElementById("job-link2-url"),
    jobTasksWrap: document.getElementById("job-tasks-wrap"),
    jobTasksInput: document.getElementById("job-tasks-input"),
    jobModalError: document.getElementById("job-modal-error"),
    jobCancelBtn: document.getElementById("job-cancel-btn"),
    jobSaveBtn: document.getElementById("job-save-btn"),
    homeJetskiSplitBtn: document.getElementById("home-jetski-split-btn"),
    taskDrawerBackdrop: document.getElementById("task-drawer-backdrop"),
    taskDrawer: document.getElementById("task-drawer"),
    tdJobBadge: document.getElementById("td-job-badge"),
    tdJobTitle: document.getElementById("td-job-title"),
    tdTaskTitle: document.getElementById("td-task-title"),
    tdCloseBtn: document.getElementById("td-close-btn"),
    tdStateSelect: document.getElementById("td-state-select"),
    tdToggleDoneBtn: document.getElementById("td-toggle-done-btn"),
    tdChatStatus: document.getElementById("td-chat-status"),
    tdJetskiInput: document.getElementById("td-jetski-input"),
    tdJetskiSendBtn: document.getElementById("td-jetski-send-btn"),
    tdJetskiOpenBtn: document.getElementById("td-jetski-open-btn"),
    tdJetskiCurrentBtn: document.getElementById("td-jetski-current-btn"),
    tdJetskiNewBtn: document.getElementById("td-jetski-new-btn"),
    tdStandaloneHint: document.getElementById("td-standalone-hint"),
    tdCompletedInput: document.getElementById("td-completed-input"),
    tdOutstandingInput: document.getElementById("td-outstanding-input"),
    tdSaveSummaryBtn: document.getElementById("td-save-summary-btn"),
    tdSummaryStatus: document.getElementById("td-summary-status"),
    tdNoteForm: document.getElementById("td-note-form"),
    tdNoteInput: document.getElementById("td-note-input"),
    tdNoteSubmit: document.getElementById("td-note-submit"),
    tdHistoryCount: document.getElementById("td-history-count"),
    tdHistoryList: document.getElementById("td-history-list"),
    tdJobGuidance: document.getElementById("td-job-guidance"),
    tdJobPauseBtn: document.getElementById("td-job-pause-btn"),
    tdJobCloseBtn: document.getElementById("td-job-close-btn"),
    tdActionsCard: document.getElementById("td-actions-card"),
    tdActionsList: document.getElementById("td-actions-list"),
    gdocsCompareModal: document.getElementById("gdocs-compare-modal"),
    gcmpPanel: document.getElementById("gcmp-panel"),
    gcmpExpandBtn: document.getElementById("gcmp-expand-btn"),
    gcmpTitle: document.getElementById("gcmp-title"),
    gcmpSubtitle: document.getElementById("gcmp-subtitle"),
    gcmpDocLink: document.getElementById("gcmp-doc-link"),
    gcmpCloseBtn: document.getElementById("gcmp-close-btn"),
    gcmpLoading: document.getElementById("gcmp-loading"),
    gcmpContent: document.getElementById("gcmp-content"),
    gcmpNotice: document.getElementById("gcmp-notice"),
    gcmpStats: document.getElementById("gcmp-stats"),
    gcmpDiffOnly: document.getElementById("gcmp-diff-only"),
    gcmpTableWrap: document.getElementById("gcmp-table-wrap"),
    gcmpTbody: document.getElementById("gcmp-tbody"),
    gcmpError: document.getElementById("gcmp-error"),
    gcmpCancelBtn: document.getElementById("gcmp-cancel-btn"),
    gcmpKeepRemoteBtn: document.getElementById("gcmp-keep-remote-btn"),
    gcmpKeepLocalBtn: document.getElementById("gcmp-keep-local-btn"),
    docPreviewModal: document.getElementById("doc-preview-modal"),
    docprevTitle: document.getElementById("docprev-title"),
    docprevSubtitle: document.getElementById("docprev-subtitle"),
    docprevCloseBtn: document.getElementById("docprev-close-btn"),
    docprevModeBar: document.getElementById("docprev-mode-bar"),
    docprevModeFormatted: document.getElementById("docprev-mode-formatted"),
    docprevModeRaw: document.getElementById("docprev-mode-raw"),
    docprevCopyBtn: document.getElementById("docprev-copy-btn"),
    docprevBody: document.getElementById("docprev-body"),
    docprevDoneBtn: document.getElementById("docprev-done-btn"),
    githubPublishModal: document.getElementById("github-publish-modal"),
    ghpTitle: document.getElementById("ghp-title"),
    ghpSubtitle: document.getElementById("ghp-subtitle"),
    ghpRefreshBtn: document.getElementById("ghp-refresh-btn"),
    ghpCloseBtn: document.getElementById("ghp-close-btn"),
    ghpBody: document.getElementById("ghp-body"),
    ghpLoading: document.getElementById("ghp-loading"),
    ghpContent: document.getElementById("ghp-content"),
    ghpBranchName: document.getElementById("ghp-branch-name"),
    ghpBranchSyncStatus: document.getElementById("ghp-branch-sync-status"),
    ghpBaseSelect: document.getElementById("ghp-base-select"),
    ghpProtectedBanner: document.getElementById("ghp-protected-banner"),
    ghpPreviewDiffBtn: document.getElementById("ghp-preview-diff-btn"),
    ghpStagedWarning: document.getElementById("ghp-staged-warning"),
    ghpCourseFilesLabel: document.getElementById("ghp-course-files-label"),
    ghpCourseSelectControls: document.getElementById("ghp-course-select-controls"),
    ghpSelectCourseAll: document.getElementById("ghp-select-course-all"),
    ghpSelectCourseNone: document.getElementById("ghp-select-course-none"),
    ghpCourseFilesList: document.getElementById("ghp-course-files-list"),
    ghpCourseFilesEmpty: document.getElementById("ghp-course-files-empty"),
    ghpRelatedGroup: document.getElementById("ghp-related-group"),
    ghpRelatedFilesLabel: document.getElementById("ghp-related-files-label"),
    ghpSelectRelatedAll: document.getElementById("ghp-select-related-all"),
    ghpSelectRelatedNone: document.getElementById("ghp-select-related-none"),
    ghpRelatedFilesList: document.getElementById("ghp-related-files-list"),
    ghpOtherDetails: document.getElementById("ghp-other-details"),
    ghpOtherSummary: document.getElementById("ghp-other-summary"),
    ghpOtherFilesList: document.getElementById("ghp-other-files-list"),
    ghpCommitMsgWrap: document.getElementById("ghp-commit-msg-wrap"),
    ghpCommitMsg: document.getElementById("ghp-commit-msg"),
    ghpPushBtn: document.getElementById("ghp-push-btn"),
    ghpPushHint: document.getElementById("ghp-push-hint"),
    ghpPushFeedback: document.getElementById("ghp-push-feedback"),
    ghpCheckGdocsBtn: document.getElementById("ghp-check-gdocs-btn"),
    ghpGateSummary: document.getElementById("ghp-gate-summary"),
    ghpChecksList: document.getElementById("ghp-checks-list"),
    ghpRemindersWrap: document.getElementById("ghp-reminders-wrap"),
    ghpRemindersList: document.getElementById("ghp-reminders-list"),
    ghpPrTitle: document.getElementById("ghp-pr-title"),
    ghpPrLockMsg: document.getElementById("ghp-pr-lock-msg"),
    ghpCreatePrBtn: document.getElementById("ghp-create-pr-btn"),
    ghpPrTargetNote: document.getElementById("ghp-pr-target-note"),
    ghpRepoLink: document.getElementById("ghp-repo-link"),
    ghpDoneBtn: document.getElementById("ghp-done-btn"),
    toast: document.getElementById("toast"),
  };

  function starIconSvg(starred) {
    return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${
      starred
        ? "M12 17.27 18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27Z"
        : "M22 9.24l-7.19-.62L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21 12 17.27 18.18 21l-1.63-7.03L22 9.24ZM12 15.4l-3.76 2.27 1-4.28-3.32-2.88 4.38-.38L12 6.1l1.71 4.04 4.38.38-3.32 2.88 1 4.28L12 15.4Z"
    }"/></svg>`;
  }

  function courseTileIconSvg(isActive, isLearningPath = false) {
    if (isLearningPath) {
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 14.5 9 2.5 2.5 0 0 1 12 11.5Z"/></svg>`;
    }
    if (isActive) {
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 3 1 9l4 2.18v6L12 21l7-3.82v-6l2-1.09V17h2V9L12 3Zm6.82 6L12 12.72 5.18 9 12 5.28 18.82 9ZM17 15.99l-5 2.73-5-2.73v-3.72L12 15l5-2.73v3.72Z"/></svg>`;
    }
    return `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M18 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2ZM6 4h5v8l-2.5-1.5L6 12V4Z"/></svg>`;
  }

  function getPageUrl(course, filename) {
    const fn = filename || (course && course.default_page) || "";
    if (course && Array.isArray(course.pages)) {
      const found = course.pages.find((p) => p.filename === fn);
      if (found && found.url) return found.url;
    }
    const code = (course && course.code) || "";
    if (code.startsWith("path--")) {
      const slug = code.slice("path--".length);
      return `/course_content/paths/${encodeURIComponent(slug)}/${encodeURIComponent(fn)}`;
    }
    return `/course_content/${encodeURIComponent(code)}/${encodeURIComponent(fn)}`;
  }

  function hideToast() {
    if (state.toastTimer) {
      clearTimeout(state.toastTimer);
      state.toastTimer = null;
    }
    els.toast.classList.add("hidden");
    els.toast.classList.remove("is-actionable");
  }

  function showToast(message, options = {}) {
    const opts = typeof options === "number" ? { duration: options } : (options || {});
    const duration = Number.isFinite(opts.duration) ? opts.duration : 2400;
    const actionLabel = opts.actionLabel || "";
    const actionHref = opts.actionHref || "";
    const dismissible = Boolean(opts.dismissible || actionLabel);

    if (!state.toastHoverBound && els.toast) {
      state.toastHoverBound = true;
      els.toast.addEventListener("mouseenter", () => {
        if (state.toastTimer) {
          clearTimeout(state.toastTimer);
          state.toastTimer = null;
        }
      });
      els.toast.addEventListener("mouseleave", () => {
        if (!els.toast.classList.contains("hidden") && state.toastDuration > 0) {
          if (state.toastTimer) clearTimeout(state.toastTimer);
          state.toastTimer = setTimeout(hideToast, Math.min(state.toastDuration, 2500));
        }
      });
    }

    els.toast.innerHTML = "";
    const msgSpan = document.createElement("span");
    msgSpan.className = "toast-msg";
    msgSpan.textContent = message;
    els.toast.appendChild(msgSpan);

    if (actionLabel && actionHref) {
      const link = document.createElement("a");
      link.className = "toast-action-link";
      link.href = actionHref;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = actionLabel;
      els.toast.appendChild(link);
    }

    if (dismissible) {
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "toast-close-btn";
      closeBtn.setAttribute("aria-label", "Dismiss notification");
      closeBtn.textContent = "×";
      closeBtn.addEventListener("click", hideToast);
      els.toast.appendChild(closeBtn);
    }

    els.toast.classList.toggle("is-actionable", dismissible);
    els.toast.classList.remove("hidden");
    state.toastDuration = duration;
    if (state.toastTimer) clearTimeout(state.toastTimer);
    if (duration > 0) {
      state.toastTimer = setTimeout(hideToast, duration);
    }
  }

  function applySidebarState() {
    els.viewerSidebar.classList.toggle("is-collapsed", !state.sidebarOpen);
    els.toggleSidebarBtn.setAttribute("aria-expanded", String(state.sidebarOpen));
  }

  function applySplitRatio(ratio, { persist = true } = {}) {
    const clamped = Math.min(78, Math.max(22, Math.round(ratio * 10) / 10));
    state.splitRatio = clamped;
    els.splitWorkspace.style.setProperty("--split-ratio", `${clamped}%`);
    els.splitDivider.setAttribute("aria-valuenow", String(Math.round(clamped)));
    if (persist) {
      window.localStorage.setItem("crh-split-ratio", String(clamped));
    }
    scheduleSplitHeaderSync();
  }

  let _splitHeaderSyncRaf = 0;

  function syncSplitHeaderHeightsNow() {
    _splitHeaderSyncRaf = 0;
    const rightHeader = els.splitRightHeader;
    const rightTabs = els.splitRightTabs;
    const rightToolbar = els.splitRightToolbar;
    const leftTabs = els.markdownPane ? els.markdownPane.querySelector(".split-left-tabs") : null;
    const leftGitBar = els.gitOriginalWrap ? els.gitOriginalWrap.querySelector(".git-pane-toolbar") : null;
    const leftMdMeta = document.getElementById("markdown-meta-bar");

    if (rightHeader) rightHeader.style.minHeight = "";
    if (rightTabs) rightTabs.style.minHeight = "";
    if (rightToolbar) rightToolbar.style.minHeight = "";
    if (leftTabs) leftTabs.style.minHeight = "";
    if (leftGitBar) leftGitBar.style.minHeight = "";
    if (leftMdMeta) leftMdMeta.style.minHeight = "";

    if (!state.splitOpen || !rightHeader || rightHeader.classList.contains("hidden") || !els.markdownPane || els.markdownPane.classList.contains("hidden")) {
      return;
    }

    // 1. Align Row 1 (tab switcher strip) bottom border across left & right panes
    if (leftTabs && rightTabs) {
      const l1 = leftTabs.getBoundingClientRect().height;
      const r1 = rightTabs.getBoundingClientRect().height;
      const max1 = Math.ceil(Math.max(l1, r1));
      if (max1 > 0) {
        leftTabs.style.minHeight = `${max1}px`;
        rightTabs.style.minHeight = `${max1}px`;
      }
    }

    // 2. Align the top edge of the left content frame/body and the right preview iframe
    const isGitMode = els.gitOriginalWrap && !els.gitOriginalWrap.classList.contains("hidden");
    const leftContentEl = isGitMode ? els.gitOriginalShell : els.markdownBody;
    if (!leftContentEl) return;

    const leftPaneTop = els.markdownPane.getBoundingClientRect().top;
    const leftHeaderH = leftContentEl.getBoundingClientRect().top - leftPaneTop;
    const rightHeaderH = rightHeader.getBoundingClientRect().height;

    if (leftHeaderH > rightHeaderH + 0.5) {
      rightHeader.style.minHeight = `${Math.round(leftHeaderH)}px`;
    } else if (rightHeaderH > leftHeaderH + 0.5) {
      const targetLeftBar = isGitMode ? leftGitBar : leftMdMeta;
      if (targetLeftBar) {
        const curH = targetLeftBar.getBoundingClientRect().height;
        targetLeftBar.style.minHeight = `${Math.round(curH + (rightHeaderH - leftHeaderH))}px`;
      }
    }
  }

  function scheduleSplitHeaderSync() {
    if (_splitHeaderSyncRaf) return;
    _splitHeaderSyncRaf = window.requestAnimationFrame(syncSplitHeaderHeightsNow);
  }

  function updateSplitRightHeader(course, gitInfo = null) {
    if (!els.splitRightHeader || !course) return;
    const currentPage = (course.pages || []).find((p) => p.filename === state.currentFilename) || null;
    if (els.splitRightBranch) {
      const br = state.branch || "local";
      els.splitRightBranch.textContent = br;
      els.splitRightBranch.title = `Active local Git branch: ${br}`;
    }
    if (els.splitRightFilename) {
      els.splitRightFilename.textContent = state.currentFilename || "";
      els.splitRightFilename.title = state.currentFilename || "";
    }
    if (els.splitRightOpenLink && state.currentFilename) {
      els.splitRightOpenLink.href = getPageUrl(course, state.currentFilename);
    }

    if (els.splitRightStatus) {
      const infoMatches = gitInfo && gitInfo.filename === state.currentFilename;
      if (infoMatches) {
        if (!gitInfo.exists_in_ref) {
          els.splitRightStatus.className = "git-compare-pill git-compare-pill--new";
          els.splitRightStatus.textContent = "New locally";
        } else if (gitInfo.has_diff) {
          els.splitRightStatus.className = "git-compare-pill git-compare-pill--diff";
          els.splitRightStatus.textContent =
            gitInfo.added_lines || gitInfo.removed_lines
              ? `Edited (+${gitInfo.added_lines} / -${gitInfo.removed_lines})`
              : "Edited locally";
        } else {
          els.splitRightStatus.className = "git-compare-pill git-compare-pill--same";
          els.splitRightStatus.textContent = "Matches GitHub";
        }
      } else {
        const gstat = (currentPage && currentPage.git_status) || "";
        if (gstat === "modified" || gstat === "added") {
          els.splitRightStatus.className = "git-compare-pill git-compare-pill--diff";
          els.splitRightStatus.textContent = "Edited locally";
        } else if (gstat === "untracked") {
          els.splitRightStatus.className = "git-compare-pill git-compare-pill--new";
          els.splitRightStatus.textContent = "New file";
        } else {
          els.splitRightStatus.className = "git-compare-pill git-compare-pill--same";
          els.splitRightStatus.textContent = "Unchanged";
        }
      }
    }

    if (els.splitRightDiffBtn) {
      const pageUrl = currentPage ? currentPage.url : getPageUrl(course, state.currentFilename || "");
      const repoPath = pageUrl.replace(/^\/+/, "");
      const gstat = (currentPage && currentPage.git_status) || "";
      const hasLocalEdit = gstat === "modified" || gstat === "added" || Boolean(gitInfo && gitInfo.has_diff);
      els.splitRightDiffBtn.classList.toggle("hidden", !hasLocalEdit);
      els.splitRightDiffBtn.dataset.diffScope = repoPath;
    }

    scheduleSplitHeaderSync();
  }

  function hasUnsavedHtml() {
    return Boolean(state.htmlData && state.htmlDraft !== (state.htmlData.content || ""));
  }

  function hasUnsavedInline() {
    return state.inlineEdits.size > 0;
  }

  function hasActiveSwapPreview() {
    return Boolean(state.swapSession && state.swapSession.activeTargetId);
  }

  function confirmDiscardUnsaved({
    checkHtml = true,
    checkInline = true,
    checkSwap = true,
    actionLabel = "leave this page",
  } = {}) {
    const dirtyHtml = checkHtml && hasUnsavedHtml();
    const dirtyInline = checkInline && hasUnsavedInline();
    const dirtySwap = checkSwap && hasActiveSwapPreview();
    if (!dirtyHtml && !dirtyInline && !dirtySwap) return true;
    const parts = [];
    if (dirtyInline) parts.push(`${state.inlineEdits.size} Quick Edit change${state.inlineEdits.size === 1 ? "" : "s"}`);
    if (dirtySwap) parts.push("an unsaved Component Swap preview");
    if (dirtyHtml) parts.push(`HTML (${state.htmlData.filename})`);
    return window.confirm(`You have unsaved changes in ${parts.join(" and ")}. Discard them and ${actionLabel}?`);
  }

  function updateHtmlDirtyUi() {
    const dirty = hasUnsavedHtml();
    els.htmlUnsavedBadge.classList.toggle("hidden", !dirty);
    els.editHtmlDirtyDot.classList.toggle("hidden", !dirty);
    els.htmlRevertBtn.disabled = !dirty;
    els.htmlSaveBtn.disabled = !dirty;
    els.htmlDraftBanner.classList.toggle("hidden", !dirty || state.htmlEditOpen);
    syncTopbarMenusUi();
  }

  function closeAllTopbarMenus() {
    state.openTopbarMenu = "";
    const pairs = [
      [els.menuEditBtn, els.menuEditPopover],
      [els.menuReviewBtn, els.menuReviewPopover],
      [els.menuPublishBtn, els.menuPublishPopover],
    ];
    pairs.forEach(([btn, pop]) => {
      if (btn) {
        btn.classList.remove("is-open");
        btn.setAttribute("aria-expanded", "false");
      }
      if (pop) pop.classList.add("hidden");
    });
  }

  function toggleTopbarMenu(name) {
    const next = state.openTopbarMenu === name ? "" : name;
    closeAllTopbarMenus();
    if (!next) return;
    if (state.notifOpen) {
      setNotifPopoverOpen(false);
    }
    state.openTopbarMenu = next;
    const map = {
      edit: [els.menuEditBtn, els.menuEditPopover],
      review: [els.menuReviewBtn, els.menuReviewPopover],
      publish: [els.menuPublishBtn, els.menuPublishPopover],
    };
    const target = map[next];
    if (target) {
      const [btn, pop] = target;
      if (btn) {
        btn.classList.add("is-open");
        btn.setAttribute("aria-expanded", "true");
      }
      if (pop) pop.classList.remove("hidden");
    }
  }

  function syncTopbarMenusUi() {
    if (els.menuEditBtn) {
      const editActive = Boolean(
        state.quickEditOpen || state.swapDrawerOpen || state.swapPickMode || state.htmlEditOpen
      );
      els.menuEditBtn.classList.toggle("is-active", editActive);
    }
    if (els.menuEditDirtyDot) {
      const editDirty = Boolean(
        state.inlineEdits.size > 0 || hasActiveSwapPreview() || hasUnsavedHtml()
      );
      els.menuEditDirtyDot.classList.toggle("hidden", !editDirty);
    }
    if (els.menuReviewBtn) {
      const reviewActive = Boolean(state.reviewDrawerOpen);
      els.menuReviewBtn.classList.toggle("is-active", reviewActive);
    }
    if (els.menuReviewBadge) {
      const openCount = state.reviewsData ? state.reviewsData.open_count || 0 : 0;
      els.menuReviewBadge.textContent = String(openCount);
      els.menuReviewBadge.classList.toggle("hidden", openCount === 0);
    }
  }

  function renderMdSyncUi() {
    const gdocs = state.markdownData && state.markdownData.gdocs;
    const linked = Boolean(gdocs && gdocs.linked);

    if (linked && gdocs.doc_url) {
      els.mdGdocLink.href = gdocs.doc_url;
      els.mdGdocLink.classList.remove("hidden");
    } else {
      els.mdGdocLink.classList.add("hidden");
    }

    if (!linked) {
      els.mdSyncStatus.classList.add("hidden");
      els.mdSyncBanner.classList.add("hidden");
      return;
    }

    const st = state.mdSyncState;
    els.mdSyncStatus.className = "sync-status-pill";
    if (state.mdSyncing) {
      els.mdSyncStatus.textContent = "Syncing Google Doc...";
      els.mdSyncStatus.classList.add("is-syncing");
    } else if (st && st.kind === "synced") {
      els.mdSyncStatus.textContent = st.text || "Google Doc synced";
      els.mdSyncStatus.classList.add("is-synced");
    } else if (st && (st.kind === "warning" || st.kind === "error")) {
      els.mdSyncStatus.textContent = st.text || "Sync needs review";
      els.mdSyncStatus.classList.add("is-warning");
    } else {
      els.mdSyncStatus.textContent = "Google Doc linked";
    }

    if (state.mdSyncing) {
      els.mdSyncBanner.className = "pane-status-banner";
      els.mdSyncBannerText.textContent = "Checking Google Doc for the latest edits...";
      els.mdSyncBannerActions.innerHTML = "";
    } else if (st && st.kind === "warning" && st.sync) {
      els.mdSyncBanner.className = "pane-status-banner is-error";
      els.mdSyncBannerText.textContent = st.sync.summary || "Google Docs sync paused.";
      els.mdSyncBannerActions.innerHTML = "";
      const reviewBtn = document.createElement("button");
      reviewBtn.type = "button";
      reviewBtn.className = "btn-inline btn-inline-primary";
      reviewBtn.textContent = "Review conflict";
      reviewBtn.addEventListener("click", () => {
        if (state.markdownData) {
          openConflictModal({
            kind: "gdocs",
            fileKind: "markdown",
            courseCode: state.markdownData.course_code,
            filename: state.markdownData.filename,
            sync: st.sync,
          });
        }
      });
      els.mdSyncBannerActions.appendChild(reviewBtn);
    } else if (st && st.kind === "error") {
      els.mdSyncBanner.className = "pane-status-banner is-error";
      els.mdSyncBannerText.textContent = st.bannerText || "Could not reach Google Docs — local editing still works.";
      els.mdSyncBannerActions.innerHTML = "";
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.className = "btn-inline";
      retryBtn.textContent = "Retry sync";
      retryBtn.addEventListener("click", () => {
        syncMarkdownWithGdocs({ mode: "manual" });
      });
      els.mdSyncBannerActions.appendChild(retryBtn);
    } else {
      els.mdSyncBanner.classList.add("hidden");
    }
  }

  function clearViewerSyncError() {
    state.viewerSyncError = null;
    renderViewerSyncErrorBanner();
  }

  function renderViewerSyncErrorBanner() {
    if (!els.viewerSyncErrorBanner) return;
    const err = state.viewerSyncError;
    const matchesCurrent = Boolean(
      err &&
      err.courseCode === state.currentCourseCode &&
      (!err.htmlFile || err.htmlFile === state.currentFilename)
    );
    if (!matchesCurrent) {
      els.viewerSyncErrorBanner.classList.add("hidden");
      scheduleSplitHeaderSync();
      return;
    }

    els.viewerSyncErrorText.textContent = err.message || "Saved locally, but Google Docs sync failed.";
    els.viewerSyncErrorActions.innerHTML = "";

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "btn-inline btn-inline-danger";
    retryBtn.disabled = Boolean(state.gdocsSyncing);
    retryBtn.textContent = state.gdocsSyncing ? "Syncing…" : "Retry sync";
    retryBtn.addEventListener("click", () => {
      retryFailedGdocsPush(err);
    });
    els.viewerSyncErrorActions.appendChild(retryBtn);

    if (err.docUrl) {
      const openLink = document.createElement("a");
      openLink.className = "btn-inline";
      openLink.href = err.docUrl;
      openLink.target = "_blank";
      openLink.rel = "noopener";
      openLink.textContent = "Open Doc ↗";
      els.viewerSyncErrorActions.appendChild(openLink);
    }

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "btn-inline";
    dismissBtn.textContent = "Dismiss";
    dismissBtn.addEventListener("click", () => {
      clearViewerSyncError();
    });
    els.viewerSyncErrorActions.appendChild(dismissBtn);

    els.viewerSyncErrorBanner.classList.remove("hidden");
    scheduleSplitHeaderSync();
  }

  async function retryFailedGdocsPush(errInfo) {
    if (!errInfo || !errInfo.courseCode || !errInfo.mdFile || state.gdocsSyncing) return null;
    const { courseCode, mdFile, htmlFile } = errInfo;
    const matchesMd = Boolean(
      state.markdownData &&
      state.markdownData.course_code === courseCode &&
      state.markdownData.filename === mdFile
    );

    const { seq, controller } = startGdocsOp("sync");
    if (matchesMd) state.mdSyncing = true;
    renderViewerSyncErrorBanner();
    renderNotificationBell();
    renderMdSyncUi();

    try {
      const { data: payload } = await fetchGdocsJsonWithTimeout(
        `/api/courses/${encodeURIComponent(courseCode)}/markdown/sync`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file: mdFile, prefer: "" }),
        },
        GDOCS_SYNC_CLIENT_TIMEOUT_MS,
        controller
      );
      if (seq !== state.gdocsCheckSeq) return null;
      const sync = payload.sync || { ok: false, status: "error", raw_error: payload.error || "Sync failed." };
      const docUrl = sync.doc_url || errInfo.docUrl || "";
      const tabLabel = sync.tab_label || errInfo.tabLabel || "";

      if (payload.file && matchesMd) {
        const course = getCourse(courseCode);
        const currentPage = course ? course.pages.find((p) => p.filename === state.currentFilename) : null;
        const isMatched = Boolean(currentPage && currentPage.markdown_file === mdFile);
        applyMarkdownPayload(payload.file, { isMatched, scrollTop: false });
      }

      if (sync.ok) {
        clearGlobalGdocsNotifItem(courseCode, mdFile);
        state.viewerSyncError = null;
        state.mdSyncState = {
          kind: "synced",
          text: sync.written ? "Google Doc synced" : "Google Doc up to date",
          sync,
        };
        state.gdocsCheck = {
          courseCode,
          mdFile,
          htmlFile: htmlFile || state.currentFilename || "",
          result: {
            ok: true,
            linked: true,
            has_remote_changes: false,
            has_direct_edits: false,
            has_pending_suggestions: false,
            remote_changes_count: 0,
            conflicts_count: 0,
            pending_suggestions_count: 0,
            mode: sync.mode || "",
            missing_baseline: false,
            last_push_status: sync.status || "",
            last_push_written: Boolean(sync.written),
            last_push_mode: sync.mode || "",
            tab_label: tabLabel,
            doc_url: docUrl,
            checked_at: new Date().toISOString(),
          },
        };
        state.lastGdocsCheckAt = Date.now();
        const modeSuffix = sync.mode === "overwrite" ? " · overwrite mode" : "";
        if (sync.written) {
          showToast(
            `Synced to Google Doc — refresh any open Docs tab to view${modeSuffix}`,
            { duration: 6000, actionLabel: docUrl ? "Open Doc ↗" : "", actionHref: docUrl, dismissible: true }
          );
        } else {
          showToast(
            "Google Doc already up to date",
            { duration: 6000, actionLabel: docUrl ? "Open Doc ↗" : "", actionHref: docUrl, dismissible: true }
          );
        }
      } else if (
        sync.status === "conflict" ||
        sync.status === "orphan_risk" ||
        sync.status === "pending_suggestions"
      ) {
        state.viewerSyncError = null;
        state.mdSyncState = { kind: "warning", text: "Sync conflict", sync };
        openConflictModal({
          kind: "gdocs",
          fileKind: "markdown",
          courseCode,
          filename: mdFile,
          sync,
          savedLocally: true,
        });
      } else {
        const reason = (sync.raw_error || sync.summary || payload.error || "").trim();
        const isTimedOut = Boolean(sync.timed_out || sync.status === "timeout");
        state.viewerSyncError = {
          courseCode,
          mdFile,
          htmlFile: htmlFile || state.currentFilename || "",
          message: reason
            ? `Saved locally, but Google Docs sync failed: ${reason}`
            : "Saved locally, but Google Docs sync failed.",
          reason,
          docUrl,
          tabLabel,
          sync,
        };
        state.mdSyncState = {
          kind: "error",
          text: "Sync failed",
          bannerText: state.viewerSyncError.message,
          sync,
        };
        state.gdocsCheck = {
          courseCode,
          mdFile,
          htmlFile: htmlFile || state.currentFilename || "",
          result: {
            ok: false,
            linked: true,
            has_remote_changes: false,
            push_failed: true,
            timed_out: isTimedOut,
            error: reason || "Google Docs sync failed.",
            error_display: isTimedOut
              ? `${(reason || "Google Doc sync timed out").replace(/\.$/, "")}. Select Sync to try again.`
              : "",
            tab_label: tabLabel,
            doc_url: docUrl,
            checked_at: new Date().toISOString(),
          },
        };
        state.lastGdocsCheckAt = Date.now();
        showToast("Google Docs sync failed — see banner for details", { duration: 5000, dismissible: true });
      }
      return payload;
    } catch (err) {
      if (seq !== state.gdocsCheckSeq) return null;
      const isTimeout = Boolean(err && err.isGdocsTimeout);
      const reason = isTimeout
        ? `Google Doc sync timed out after ${err.timeoutSec}s. Select Sync to try again.`
        : ((err && err.message) ? err.message : "Network error");
      state.viewerSyncError = {
        ...errInfo,
        message: `Saved locally, but Google Docs sync failed: ${reason}`,
        reason,
      };
      state.gdocsCheck = {
        courseCode,
        mdFile,
        htmlFile: htmlFile || state.currentFilename || "",
        result: {
          ok: false,
          linked: true,
          has_remote_changes: false,
          push_failed: true,
          timed_out: isTimeout,
          error: reason,
          error_display: isTimeout ? reason : "",
          tab_label: errInfo.tabLabel || "",
          doc_url: errInfo.docUrl || "",
          checked_at: new Date().toISOString(),
        },
      };
      showToast(
        isTimeout ? `Google Doc sync timed out after ${err.timeoutSec}s` : `Google Docs sync failed (${reason})`,
        { duration: 5000, dismissible: true }
      );
      return null;
    } finally {
      if (finishGdocsOp(seq, controller)) {
        if (matchesMd) state.mdSyncing = false;
        renderViewerSyncErrorBanner();
        renderNotificationBell();
        renderMdSyncUi();
      }
    }
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function unescapeMdEscapes(str) {
    return str.replace(/\\([\\`*_{}[\]()#+\-.!|])/g, "$1");
  }

  function renderInlineMarkdown(rawText) {
    let text = escapeHtml(unescapeMdEscapes(rawText));

    // Preserve inline code spans first
    const codeSpans = [];
    text = text.replace(/`([^`]+)`/g, (_, code) => {
      const idx = codeSpans.length;
      codeSpans.push(`<code>${code}</code>`);
      return `\u0000CODE${idx}\u0000`;
    });

    // Links: [label](url) — allow only safe http(s), root-relative, or fragment URLs
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
      const cleanUrl = url.replace(/&amp;/g, "&");
      const isSafe = /^(https?:\/\/|\/|#)/i.test(cleanUrl);
      if (!isSafe) return label;
      const attrs = /^https?:\/\//i.test(cleanUrl) ? ' target="_blank" rel="noopener"' : "";
      return `<a href="${escapeHtml(cleanUrl)}"${attrs}>${label}</a>`;
    });

    // Bold + italic, bold, italic
    text = text.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
    text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    text = text.replace(/(^|[\s(>\[“"';])\*([^*\n]+)\*(?=$|[\s.,;:!?)\]"”'&<])/g, "$1<em>$2</em>");

    // Restore inline code spans
    text = text.replace(/\u0000CODE(\d+)\u0000/g, (_, idx) => codeSpans[Number(idx)] || "");
    return text;
  }

  function splitTableRow(line) {
    const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
    const cells = [];
    let cur = "";
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
        cur += "|";
        i++;
      } else if (trimmed[i] === "|") {
        cells.push(cur.trim());
        cur = "";
      } else {
        cur += trimmed[i];
      }
    }
    cells.push(cur.trim());
    return cells;
  }

  function isTableSeparator(line) {
    const trimmed = line.trim();
    if (!trimmed.includes("|") && !trimmed.includes("-")) return false;
    const cells = splitTableRow(trimmed);
    return cells.length > 0 && cells.every((c) => /^:?-{3,}:?$/.test(c));
  }

  function renderMarkdownToHtml(mdText) {
    state.mdComponentAnnotations = [];
    const lines = mdText.replace(/\r\n?/g, "\n").split("\n");
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      // Fenced code blocks
      const fenceMatch = trimmed.match(/^```(.*)$/);
      if (fenceMatch) {
        const codeLines = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
        continue;
      }

      // Horizontal rule
      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        out.push("<hr />");
        i++;
        continue;
      }

      // Headings (# through ######)
      const hMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (hMatch) {
        const level = hMatch[1].length;
        out.push(`<h${level}>${renderInlineMarkdown(hMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // Component annotation marker lines: *[Component ...]* or *\[Component ...\]*
      const unescapedTrim = unescapeMdEscapes(trimmed);
      if (/^\*\[Component[^\]]*\]\*$/.test(unescapedTrim)) {
        const note = unescapedTrim.slice(2, -2);
        const idMatch = note.match(/#([A-Za-z0-9_-]+)/);
        const clsMatch = note.match(/\.([A-Za-z0-9_-]+)/);
        const codeMatch = note.match(/Component\s+([0-9]+[A-Z]?)/i);
        let nextHeading = "";
        let nextSnippet = "";
        for (let k = i + 1; k < Math.min(lines.length, i + 14); k++) {
          const cand = unescapeMdEscapes(lines[k].trim());
          if (!cand || /^\|[\s:-]+\|$/.test(cand) || /^\*\[Component/.test(cand)) continue;
          const hm = cand.match(/^#{1,6}\s+(.+)$/);
          if (hm && !nextHeading) {
            nextHeading = hm[1].replace(/\*\*|\*|`/g, "").trim();
            continue;
          }
          const plain = cand
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .replace(/\|/g, " ")
            .replace(/^[-*]\s+/, "")
            .replace(/\*\*|\*|`/g, "")
            .replace(/\s+/g, " ")
            .trim();
          if (plain.length >= 10 && !nextSnippet) {
            nextSnippet = plain.slice(0, 90);
            break;
          }
        }
        const compIdx = state.mdComponentAnnotations.length;
        state.mdComponentAnnotations.push({
          rawNote: note,
          codeHint: codeMatch ? codeMatch[1].toUpperCase() : "",
          elementIdHint: idMatch ? idMatch[1] : "",
          classHint: clsMatch ? clsMatch[1] : "",
          nextHeading,
          nextSnippet,
        });
        out.push(
          `<div class="md-component-note" data-md-comp-idx="${compIdx}">` +
            `<span class="md-component-note-text">${escapeHtml(note)}</span>` +
            `<button type="button" class="md-component-swap-btn" data-md-comp-idx="${compIdx}" title="Locate this block in the HTML preview and test another component">Swap preview</button>` +
          `</div>`
        );
        i++;
        continue;
      }

      // Standalone Image / Diagram placeholder markers: \[Image: ...\] or \[Diagram: ...\]
      if (/^\[(Image|Diagram|Video|Interactive):[^\]]+\]$/.test(unescapedTrim)) {
        out.push(`<div class="md-media-note">${escapeHtml(unescapedTrim.slice(1, -1))}</div>`);
        i++;
        continue;
      }

      // GFM Table
      if (
        trimmed.includes("|") &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      ) {
        const headers = splitTableRow(lines[i]);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        let tbl = '<div class="md-table-wrap"><table><thead><tr>';
        headers.forEach((h) => {
          tbl += `<th>${renderInlineMarkdown(h)}</th>`;
        });
        tbl += "</tr></thead><tbody>";
        rows.forEach((r) => {
          tbl += "<tr>";
          for (let c = 0; c < Math.max(headers.length, r.length); c++) {
            tbl += `<td>${renderInlineMarkdown(r[c] || "")}</td>`;
          }
          tbl += "</tr>";
        });
        tbl += "</tbody></table></div>";
        out.push(tbl);
        continue;
      }

      // Blockquote
      if (trimmed.startsWith(">")) {
        const bqLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          bqLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        out.push(`<blockquote><p>${renderInlineMarkdown(bqLines.join(" "))}</p></blockquote>`);
        continue;
      }

      // Ordered or Unordered list (supports 1 nested sub-list level)
      const listMatch = line.match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
      if (listMatch) {
        const baseIndent = listMatch[1].length;
        const isOrdered = /\d+\./.test(listMatch[2]);
        const tag = isOrdered ? "ol" : "ul";
        const items = [];

        while (i < lines.length) {
          const cur = lines[i];
          if (!cur.trim()) break;
          const m = cur.match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
          if (!m) break;
          const indent = m[1].length;
          const itemOrdered = /\d+\./.test(m[2]);

          if (indent > baseIndent && items.length > 0) {
            const subTag = itemOrdered ? "ol" : "ul";
            const subItems = [];
            while (i < lines.length) {
              const subLine = lines[i];
              const sm = subLine.match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
              if (!sm || sm[1].length <= baseIndent) break;
              subItems.push(`<li>${renderInlineMarkdown(sm[3])}</li>`);
              i++;
            }
            items[items.length - 1] += `<${subTag}>${subItems.join("")}</${subTag}>`;
            continue;
          }

          if (indent < baseIndent || itemOrdered !== isOrdered) break;
          items.push(renderInlineMarkdown(m[3]));
          i++;
        }

        out.push(`<${tag}>${items.map((it) => `<li>${it}</li>`).join("")}</${tag}>`);
        continue;
      }

      // Standard paragraph (join consecutive non-blank plain lines)
      const paraLines = [];
      while (i < lines.length) {
        const pLine = lines[i];
        const pTrim = pLine.trim();
        const pUnescaped = unescapeMdEscapes(pTrim);
        if (
          !pTrim ||
          /^#{1,6}\s+/.test(pTrim) ||
          pTrim.startsWith("```") ||
          pTrim.startsWith(">") ||
          /^(-{3,}|\*{3,}|_{3,})$/.test(pTrim) ||
          /^\s*([-*]|\d+\.)\s+/.test(pLine) ||
          /^\*\[Component[^\]]*\]\*$/.test(pUnescaped) ||
          /^\[(Image|Diagram|Video|Interactive):[^\]]+\]$/.test(pUnescaped) ||
          (pTrim.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(pTrim);
        i++;
      }
      if (paraLines.length > 0) {
        out.push(`<p>${renderInlineMarkdown(paraLines.join(" "))}</p>`);
      } else {
        i++;
      }
    }

    return out.join("\n");
  }

  /* ==================== MARKDOWN TRACK-CHANGES DIFF RENDERER ==================== */

  function lcsDiffTokens(a, b, maxCells = 180000) {
    let start = 0;
    let endA = a.length;
    let endB = b.length;
    while (start < endA && start < endB && a[start] === b[start]) start++;
    while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
      endA--;
      endB--;
    }

    const ops = [];
    if (start > 0) {
      ops.push({ type: "eq", aItems: a.slice(0, start), bItems: b.slice(0, start) });
    }

    const midA = a.slice(start, endA);
    const midB = b.slice(start, endB);
    const m = midA.length;
    const n = midB.length;

    if (m === 0 && n > 0) {
      ops.push({ type: "ins", aItems: [], bItems: midB });
    } else if (n === 0 && m > 0) {
      ops.push({ type: "del", aItems: midA, bItems: [] });
    } else if (m > 0 && n > 0) {
      if (m * n > maxCells) {
        ops.push({ type: "del", aItems: midA, bItems: [] });
        ops.push({ type: "ins", aItems: [], bItems: midB });
      } else {
        const dp = new Int32Array((m + 1) * (n + 1));
        const stride = n + 1;
        for (let i = m - 1; i >= 0; i--) {
          const rowOff = i * stride;
          const nextRow = (i + 1) * stride;
          for (let j = n - 1; j >= 0; j--) {
            if (midA[i] === midB[j]) {
              dp[rowOff + j] = dp[nextRow + j + 1] + 1;
            } else {
              const down = dp[nextRow + j];
              const right = dp[rowOff + j + 1];
              dp[rowOff + j] = down >= right ? down : right;
            }
          }
        }
        const raw = [];
        let i = 0;
        let j = 0;
        while (i < m && j < n) {
          if (midA[i] === midB[j]) {
            raw.push({ type: "eq", a: midA[i], b: midB[j] });
            i++;
            j++;
          } else if (dp[(i + 1) * stride + j] >= dp[i * stride + j + 1]) {
            raw.push({ type: "del", a: midA[i], b: null });
            i++;
          } else {
            raw.push({ type: "ins", a: null, b: midB[j] });
            j++;
          }
        }
        while (i < m) {
          raw.push({ type: "del", a: midA[i++], b: null });
        }
        while (j < n) {
          raw.push({ type: "ins", a: null, b: midB[j++] });
        }
        raw.forEach((step) => {
          const prev = ops[ops.length - 1];
          if (prev && prev.type === step.type) {
            if (step.a !== null) prev.aItems.push(step.a);
            if (step.b !== null) prev.bItems.push(step.b);
          } else {
            ops.push({
              type: step.type,
              aItems: step.a !== null ? [step.a] : [],
              bItems: step.b !== null ? [step.b] : [],
            });
          }
        });
      }
    }

    if (endA < a.length) {
      ops.push({ type: "eq", aItems: a.slice(endA), bItems: b.slice(endB) });
    }
    return ops;
  }

  function stripUnbalancedMdMarkers(str) {
    // Avoid stray raw ** or * when a word-level diff splits inside bold/italic phrasing
    let s = str;
    const dbl = (s.match(/\*\*/g) || []).length;
    if (dbl % 2 === 1) {
      s = s.replace(/\*\*/g, "");
    }
    return s;
  }

  function renderTrackedInlineMarkdown(oldText, newText) {
    if (oldText === newText) {
      return renderInlineMarkdown(newText);
    }
    const oldToks = String(oldText || "").split(/(\s+)/).filter((t) => t.length > 0);
    const newToks = String(newText || "").split(/(\s+)/).filter((t) => t.length > 0);
    const ops = lcsDiffTokens(oldToks, newToks, 200000);
    const parts = [];
    ops.forEach((op) => {
      if (op.type === "eq") {
        parts.push(renderInlineMarkdown(stripUnbalancedMdMarkers(op.bItems.join(""))));
      } else if (op.type === "del") {
        const raw = op.aItems.join("");
        if (!raw.trim()) {
          parts.push(escapeHtml(raw));
        } else {
          const lead = raw.match(/^\s*/)[0];
          const trail = raw.match(/\s*$/)[0];
          const core = raw.slice(lead.length, raw.length - trail.length);
          parts.push(`${escapeHtml(lead)}<del class="md-tc-del">${renderInlineMarkdown(stripUnbalancedMdMarkers(core))}</del>${escapeHtml(trail)}`);
        }
      } else if (op.type === "ins") {
        const raw = op.bItems.join("");
        if (!raw.trim()) {
          parts.push(escapeHtml(raw));
        } else {
          const lead = raw.match(/^\s*/)[0];
          const trail = raw.match(/\s*$/)[0];
          const core = raw.slice(lead.length, raw.length - trail.length);
          parts.push(`${escapeHtml(lead)}<ins class="md-tc-ins">${renderInlineMarkdown(stripUnbalancedMdMarkers(core))}</ins>${escapeHtml(trail)}`);
        }
      }
    });
    return parts.join("");
  }

  function parseMarkdownBlocksForDiff(mdText) {
    const lines = String(mdText || "").replace(/\r\n?/g, "\n").split("\n");
    const blocks = [];
    let currentHeading = "";
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();
      if (!trimmed) {
        i++;
        continue;
      }

      if (/^```/.test(trimmed)) {
        const codeLines = [];
        const startI = i;
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length) i++;
        blocks.push({
          type: "code",
          text: codeLines.join("\n"),
          raw: lines.slice(startI, i).join("\n"),
          heading: currentHeading,
        });
        continue;
      }

      if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
        blocks.push({ type: "hr", text: "", raw: trimmed, heading: currentHeading });
        i++;
        continue;
      }

      const hMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
      if (hMatch) {
        const headingClean = hMatch[2].replace(/\*\*|\*|`/g, "").trim();
        currentHeading = headingClean;
        blocks.push({
          type: "heading",
          level: hMatch[1].length,
          text: hMatch[2],
          raw: trimmed,
          heading: headingClean,
        });
        i++;
        continue;
      }

      const unescapedTrim = unescapeMdEscapes(trimmed);
      if (/^\*\[Component[^\]]*\]\*$/.test(unescapedTrim)) {
        blocks.push({
          type: "component_note",
          text: unescapedTrim.slice(2, -2),
          raw: unescapedTrim,
          heading: currentHeading,
        });
        i++;
        continue;
      }

      if (/^\[(Image|Diagram|Video|Interactive):[^\]]+\]$/.test(unescapedTrim)) {
        blocks.push({
          type: "media_note",
          text: unescapedTrim.slice(1, -1),
          raw: unescapedTrim,
          heading: currentHeading,
        });
        i++;
        continue;
      }

      if (trimmed.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
        const startI = i;
        const headers = splitTableRow(lines[i]);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
          rows.push(splitTableRow(lines[i]));
          i++;
        }
        blocks.push({
          type: "table",
          headers,
          rows,
          raw: lines.slice(startI, i).join("\n"),
          heading: currentHeading,
        });
        continue;
      }

      if (trimmed.startsWith(">")) {
        const bqLines = [];
        const startI = i;
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          bqLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        blocks.push({
          type: "blockquote",
          text: bqLines.join(" "),
          raw: lines.slice(startI, i).join("\n"),
          heading: currentHeading,
        });
        continue;
      }

      const listMatch = line.match(/^(\s*)([-*]|\d+\.)\s+(.+)$/);
      if (listMatch) {
        blocks.push({
          type: "list_item",
          indent: listMatch[1].length,
          ordered: /\d+\./.test(listMatch[2]),
          text: listMatch[3],
          raw: line.trimEnd(),
          heading: currentHeading,
        });
        i++;
        continue;
      }

      const paraLines = [];
      while (i < lines.length) {
        const pLine = lines[i];
        const pTrim = pLine.trim();
        const pUnescaped = unescapeMdEscapes(pTrim);
        if (
          !pTrim ||
          /^#{1,6}\s+/.test(pTrim) ||
          pTrim.startsWith("```") ||
          pTrim.startsWith(">") ||
          /^(-{3,}|\*{3,}|_{3,})$/.test(pTrim) ||
          /^\s*([-*]|\d+\.)\s+/.test(pLine) ||
          /^\*\[Component[^\]]*\]\*$/.test(pUnescaped) ||
          /^\[(Image|Diagram|Video|Interactive):[^\]]+\]$/.test(pUnescaped) ||
          (pTrim.includes("|") && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
        ) {
          break;
        }
        paraLines.push(pTrim);
        i++;
      }
      if (paraLines.length > 0) {
        const joined = paraLines.join(" ");
        blocks.push({
          type: "paragraph",
          text: joined,
          raw: joined,
          heading: currentHeading,
        });
      } else {
        i++;
      }
    }
    return blocks;
  }

  function renderMarkdownTrackedDiff(originalMd, proposedMd) {
    const origBlocks = parseMarkdownBlocksForDiff(originalMd);
    const propBlocks = parseMarkdownBlocksForDiff(proposedMd);
    const origKeys = origBlocks.map((b) => `${b.type}\u0001${b.raw}`);
    const propKeys = propBlocks.map((b) => `${b.type}\u0001${b.raw}`);
    const keyOps = lcsDiffTokens(origKeys, propKeys, 250000);

    // Map keyOps back onto block slices, merging adjacent del+ins into replace chunks
    const rawChunks = [];
    let oi = 0;
    let pi = 0;
    keyOps.forEach((op) => {
      if (op.type === "eq") {
        const len = op.aItems.length;
        rawChunks.push({ type: "eq", orig: origBlocks.slice(oi, oi + len), prop: propBlocks.slice(pi, pi + len) });
        oi += len;
        pi += len;
      } else if (op.type === "del") {
        const len = op.aItems.length;
        rawChunks.push({ type: "del", orig: origBlocks.slice(oi, oi + len), prop: [] });
        oi += len;
      } else if (op.type === "ins") {
        const len = op.bItems.length;
        const prev = rawChunks[rawChunks.length - 1];
        if (prev && prev.type === "del") {
          prev.type = "replace";
          prev.prop = propBlocks.slice(pi, pi + len);
        } else {
          rawChunks.push({ type: "ins", orig: [], prop: propBlocks.slice(pi, pi + len) });
        }
        pi += len;
      }
    });

    const out = [];
    const changes = [];
    let openListTag = "";

    const closeList = () => {
      if (openListTag) {
        out.push(`</${openListTag}>`);
        openListTag = "";
      }
    };
    const ensureList = (ordered) => {
      const tag = ordered ? "ol" : "ul";
      if (openListTag !== tag) {
        closeList();
        out.push(`<${tag}>`);
        openListTag = tag;
      }
    };

    const nextChange = (heading, snippet) => {
      const idx = changes.length;
      changes.push({ idx, heading: heading || "", snippet: String(snippet || "").slice(0, 120) });
      return idx;
    };

    const renderPlainBlock = (b) => {
      if (b.type === "list_item") {
        ensureList(b.ordered);
        out.push(`<li>${renderInlineMarkdown(b.text)}</li>`);
        return;
      }
      closeList();
      if (b.type === "heading") {
        out.push(`<h${b.level}>${renderInlineMarkdown(b.text)}</h${b.level}>`);
      } else if (b.type === "paragraph") {
        out.push(`<p>${renderInlineMarkdown(b.text)}</p>`);
      } else if (b.type === "blockquote") {
        out.push(`<blockquote><p>${renderInlineMarkdown(b.text)}</p></blockquote>`);
      } else if (b.type === "hr") {
        out.push("<hr />");
      } else if (b.type === "code") {
        out.push(`<pre><code>${escapeHtml(b.text)}</code></pre>`);
      } else if (b.type === "component_note") {
        out.push(`<div class="md-component-note"><span class="md-component-note-text">${escapeHtml(b.text)}</span></div>`);
      } else if (b.type === "media_note") {
        out.push(`<div class="md-media-note">${escapeHtml(b.text)}</div>`);
      } else if (b.type === "table") {
        let tbl = '<div class="md-table-wrap"><table><thead><tr>';
        b.headers.forEach((h) => { tbl += `<th>${renderInlineMarkdown(h)}</th>`; });
        tbl += "</tr></thead><tbody>";
        b.rows.forEach((r) => {
          tbl += "<tr>";
          for (let c = 0; c < Math.max(b.headers.length, r.length); c++) {
            tbl += `<td>${renderInlineMarkdown(r[c] || "")}</td>`;
          }
          tbl += "</tr>";
        });
        tbl += "</tbody></table></div>";
        out.push(tbl);
      }
    };

    const renderWholeChangeBlock = (b, mode) => {
      const idx = nextChange(b.heading, b.text || b.raw);
      const clsSuffix = mode === "ins" ? "inserted" : "deleted";
      if (b.type === "list_item") {
        ensureList(b.ordered);
        out.push(`<li class="md-tc-li-${clsSuffix}" data-gdocs-change-idx="${idx}">${renderInlineMarkdown(b.text)}</li>`);
        return;
      }
      closeList();
      let inner = "";
      if (b.type === "heading") inner = `<h${b.level}>${renderInlineMarkdown(b.text)}</h${b.level}>`;
      else if (b.type === "paragraph") inner = `<p>${renderInlineMarkdown(b.text)}</p>`;
      else if (b.type === "blockquote") inner = `<blockquote><p>${renderInlineMarkdown(b.text)}</p></blockquote>`;
      else if (b.type === "code") inner = `<pre><code>${escapeHtml(b.text)}</code></pre>`;
      else if (b.type === "component_note") inner = `<div class="md-component-note"><span class="md-component-note-text">${escapeHtml(b.text)}</span></div>`;
      else if (b.type === "media_note") inner = `<div class="md-media-note">${escapeHtml(b.text)}</div>`;
      else if (b.type === "table") {
        let tbl = '<div class="md-table-wrap"><table><thead><tr>';
        b.headers.forEach((h) => { tbl += `<th>${renderInlineMarkdown(h)}</th>`; });
        tbl += "</tr></thead><tbody>";
        b.rows.forEach((r) => {
          tbl += "<tr>";
          for (let c = 0; c < Math.max(b.headers.length, r.length); c++) {
            tbl += `<td>${renderInlineMarkdown(r[c] || "")}</td>`;
          }
          tbl += "</tr>";
        });
        tbl += "</tbody></table></div>";
        inner = tbl;
      } else {
        inner = "<hr />";
      }
      out.push(`<div class="md-tc-block md-tc-block--${clsSuffix}" data-gdocs-change-idx="${idx}">${inner}</div>`);
    };

    const renderPairedBlock = (ob, pb) => {
      if (ob.type === "table" && pb.type === "table") {
        closeList();
        const colCount = Math.max(ob.headers.length, pb.headers.length);
        const rowCount = Math.max(ob.rows.length, pb.rows.length);
        let tbl = '<div class="md-table-wrap"><table><thead><tr>';
        for (let c = 0; c < colCount; c++) {
          const oh = ob.headers[c] || "";
          const ph = pb.headers[c] || "";
          if (oh !== ph) {
            const idx = nextChange(pb.heading || ob.heading, oh || ph);
            tbl += `<th class="md-tc-cell-changed" data-gdocs-change-idx="${idx}">${renderTrackedInlineMarkdown(oh, ph)}</th>`;
          } else {
            tbl += `<th>${renderInlineMarkdown(ph)}</th>`;
          }
        }
        tbl += "</tr></thead><tbody>";
        for (let r = 0; r < rowCount; r++) {
          const orow = ob.rows[r] || [];
          const prow = pb.rows[r] || [];
          const cMax = Math.max(colCount, orow.length, prow.length);
          tbl += "<tr>";
          for (let c = 0; c < cMax; c++) {
            const oc = orow[c] || "";
            const pc = prow[c] || "";
            if (oc !== pc) {
              const idx = nextChange(pb.heading || ob.heading, oc || pc);
              tbl += `<td class="md-tc-cell-changed" data-gdocs-change-idx="${idx}">${renderTrackedInlineMarkdown(oc, pc)}</td>`;
            } else {
              tbl += `<td>${renderInlineMarkdown(pc)}</td>`;
            }
          }
          tbl += "</tr>";
        }
        tbl += "</tbody></table></div>";
        out.push(tbl);
        return;
      }

      const idx = nextChange(pb.heading || ob.heading, ob.text || pb.text);
      const tracked = renderTrackedInlineMarkdown(ob.text, pb.text);
      if (pb.type === "list_item") {
        ensureList(pb.ordered);
        out.push(`<li class="md-tc-li-changed" data-gdocs-change-idx="${idx}">${tracked}</li>`);
        return;
      }
      closeList();
      if (pb.type === "heading") {
        out.push(`<div class="md-tc-block md-tc-block--changed" data-gdocs-change-idx="${idx}"><h${pb.level}>${tracked}</h${pb.level}></div>`);
      } else if (pb.type === "blockquote") {
        out.push(`<div class="md-tc-block md-tc-block--changed" data-gdocs-change-idx="${idx}"><blockquote><p>${tracked}</p></blockquote></div>`);
      } else {
        out.push(`<div class="md-tc-block md-tc-block--changed" data-gdocs-change-idx="${idx}"><p>${tracked}</p></div>`);
      }
    };

    rawChunks.forEach((chunk) => {
      if (chunk.type === "eq") {
        chunk.prop.forEach(renderPlainBlock);
      } else if (chunk.type === "del") {
        chunk.orig.forEach((b) => renderWholeChangeBlock(b, "del"));
      } else if (chunk.type === "ins") {
        chunk.prop.forEach((b) => renderWholeChangeBlock(b, "ins"));
      } else if (chunk.type === "replace") {
        const usedProp = new Set();
        const oList = chunk.orig;
        const pList = chunk.prop;
        let piCursor = 0;
        for (let oiIdx = 0; oiIdx < oList.length; oiIdx++) {
          const ob = oList[oiIdx];
          let matchedPIdx = -1;
          for (let j = piCursor; j < pList.length; j++) {
            if (!usedProp.has(j) && pList[j].type === ob.type && ["paragraph", "heading", "blockquote", "list_item", "table"].includes(ob.type)) {
              matchedPIdx = j;
              break;
            }
          }
          if (matchedPIdx !== -1) {
            for (let j = piCursor; j < matchedPIdx; j++) {
              if (!usedProp.has(j)) {
                usedProp.add(j);
                renderWholeChangeBlock(pList[j], "ins");
              }
            }
            usedProp.add(matchedPIdx);
            renderPairedBlock(ob, pList[matchedPIdx]);
            piCursor = matchedPIdx + 1;
          } else {
            renderWholeChangeBlock(ob, "del");
          }
        }
        for (let j = 0; j < pList.length; j++) {
          if (!usedProp.has(j)) {
            renderWholeChangeBlock(pList[j], "ins");
          }
        }
      }
    });

    closeList();
    return { html: out.join("\n"), changes };
  }

  function populateMarkdownDropdown(course) {
    els.markdownFileSelect.innerHTML = "";
    const files = Array.isArray(course.markdown_files) ? course.markdown_files : [];
    if (files.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "No Markdown files found";
      els.markdownFileSelect.appendChild(opt);
      els.markdownFileSelect.disabled = true;
      return;
    }

    els.markdownFileSelect.disabled = false;
    const courseDocs = files.filter((f) => f.group === "course");
    const refDocs = files.filter((f) => f.group !== "course");

    const appendGroup = (label, list) => {
      if (list.length === 0) return;
      const og = document.createElement("optgroup");
      og.label = label;
      list.forEach((f) => {
        const opt = document.createElement("option");
        opt.value = f.filename;
        opt.textContent = f.label;
        og.appendChild(opt);
      });
      els.markdownFileSelect.appendChild(og);
    };

    if (courseDocs.length > 0 && refDocs.length > 0) {
      appendGroup("Course pages", courseDocs);
      appendGroup("Course docs", refDocs);
    } else {
      files.forEach((f) => {
        const opt = document.createElement("option");
        opt.value = f.filename;
        opt.textContent = f.label;
        els.markdownFileSelect.appendChild(opt);
      });
    }

    if (state.currentMarkdownFile) {
      els.markdownFileSelect.value = state.currentMarkdownFile;
    }
  }

  function applyMarkdownPayload(data, { isMatched = false, scrollTop = false } = {}) {
    state.markdownData = data;
    const rev = state.gdocsReview;
    const isActiveReview = Boolean(
      rev && rev.courseCode === data.course_code && rev.mdFile === data.filename
    );
    if (!isActiveReview) {
      els.markdownRendered.innerHTML = renderMarkdownToHtml(data.content || "");
    }
    els.markdownRendered.classList.remove("hidden");
    els.markdownEmpty.classList.add("hidden");

    const metaParts = [data.filename];
    if (typeof data.line_count === "number") metaParts.push(`${data.line_count} lines`);
    const rel = formatRelativeTime(data.last_modified);
    if (rel) metaParts.push(rel);
    if (isMatched) metaParts.push("Matched to current page");
    els.markdownMetaText.textContent = metaParts.join(" · ");

    renderMdSyncUi();

    if (scrollTop && !isActiveReview) {
      els.markdownBody.scrollTop = 0;
    }
  }

  async function syncMarkdownWithGdocs({ mode = "pull", prefer = "" } = {}) {
    const md = state.markdownData;
    if (!md || !md.gdocs || !md.gdocs.linked) return null;

    const courseCode = md.course_code;
    const filename = md.filename;
    const course = getCourse(courseCode);
    const currentPage = course ? course.pages.find((p) => p.filename === state.currentFilename) : null;
    const isMatched = Boolean(currentPage && currentPage.markdown_file === filename);

    state.mdSyncing = true;
    state.gdocsSyncing = true;
    renderMdSyncUi();
    renderNotificationBell();

    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/markdown/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ file: filename, prefer }),
      });
      const payload = await res.json();

      // Guard against user switching files while sync was in flight
      if (!state.markdownData || state.markdownData.filename !== filename || state.markdownData.course_code !== courseCode) {
        return payload;
      }

      const sync = payload.sync || { ok: false, status: "error", summary: payload.error || "Sync failed." };
      const docUrl = sync.doc_url || (md.gdocs && md.gdocs.doc_url) || "";
      const tabLabel = sync.tab_label || (md.gdocs && md.gdocs.tab_label) || "";
      if (payload.file) {
        applyMarkdownPayload(payload.file, { isMatched, scrollTop: false });
      }

      if (sync.ok) {
        clearGlobalGdocsNotifItem(courseCode, filename);
        state.viewerSyncError = null;
        state.mdSyncState = {
          kind: "synced",
          text: sync.written ? "Google Doc synced" : "Google Doc up to date",
          sync,
        };
        if (isMatched) {
          state.gdocsCheck = {
            courseCode,
            mdFile: filename,
            htmlFile: state.currentFilename || "",
            result: {
              ok: true,
              linked: true,
              has_remote_changes: false,
              has_direct_edits: false,
              has_pending_suggestions: false,
              remote_changes_count: 0,
              conflicts_count: 0,
              pending_suggestions_count: 0,
              mode: sync.mode || "",
              missing_baseline: false,
              last_push_status: sync.status || "",
              last_push_written: Boolean(sync.written),
              last_push_mode: sync.mode || "",
              tab_label: tabLabel,
              doc_url: docUrl,
              checked_at: new Date().toISOString(),
            },
          };
          state.lastGdocsCheckAt = Date.now();
        }
        if (mode === "pull") {
          showToast(sync.status === "pulled" ? sync.summary : "Up to date with Google Doc");
        } else if (sync.written) {
          const modeSuffix = sync.mode === "overwrite" ? " · overwrite mode" : "";
          showToast(
            `Synced to Google Doc — refresh any open Docs tab to view${modeSuffix}`,
            { duration: 6000, actionLabel: docUrl ? "Open Doc ↗" : "", actionHref: docUrl, dismissible: true }
          );
        } else {
          showToast(
            sync.summary || "Up to date with Google Doc",
            { duration: 6000, actionLabel: docUrl ? "Open Doc ↗" : "", actionHref: docUrl, dismissible: true }
          );
        }
      } else if (sync.status === "conflict" || sync.status === "orphan_risk" || sync.status === "pending_suggestions") {
        state.viewerSyncError = null;
        state.mdSyncState = { kind: "warning", text: "Sync conflict", sync };
        openConflictModal({
          kind: "gdocs",
          fileKind: "markdown",
          courseCode,
          filename,
          sync,
        });
      } else {
        const reason = (sync.raw_error || sync.summary || "").trim();
        const errMsg = reason
          ? `Saved locally, but Google Docs sync failed: ${reason}`
          : "Saved locally, but Google Docs sync failed.";
        state.mdSyncState = {
          kind: "error",
          text: "Sync error",
          bannerText: errMsg,
          sync,
        };
        if (isMatched) {
          state.viewerSyncError = {
            courseCode,
            mdFile: filename,
            htmlFile: state.currentFilename || "",
            message: errMsg,
            reason,
            docUrl,
            tabLabel,
            sync,
          };
          state.gdocsCheck = {
            courseCode,
            mdFile: filename,
            htmlFile: state.currentFilename || "",
            result: {
              ok: false,
              linked: true,
              has_remote_changes: false,
              push_failed: true,
              error: reason || "Google Docs sync failed.",
              tab_label: tabLabel,
              doc_url: docUrl,
              checked_at: new Date().toISOString(),
            },
          };
          state.lastGdocsCheckAt = Date.now();
        }
        if (mode !== "pull") {
          showToast("Google Docs sync failed — see banner for details", { duration: 5000, dismissible: true });
        }
      }
      return payload;
    } catch (err) {
      if (state.markdownData && state.markdownData.filename === filename) {
        state.mdSyncState = {
          kind: "error",
          text: "Sync error",
          bannerText: `Could not reach Google Docs (${err.message}).`,
        };
      }
      return null;
    } finally {
      state.mdSyncing = false;
      state.gdocsSyncing = false;
      renderMdSyncUi();
      renderViewerSyncErrorBanner();
      renderNotificationBell();
    }
  }

  // =========================================================================
  // =========================================================================
  // NOTIFICATION BELL, GOOGLE DOCS REMOTE EDITS & BLUEPRINT GAP REVIEW
  // =========================================================================
  function getLinkedGdocsTarget() {
    const course = getCourse(state.currentCourseCode);
    if (!course || !state.currentFilename) return null;
    const page = course.pages.find((p) => p.filename === state.currentFilename);
    const mdFile = (page && page.markdown_file) || "";
    if (!mdFile) return null;
    const mdEntry = (course.markdown_files || []).find((f) => f.filename === mdFile);
    if (!mdEntry || !mdEntry.gdocs_linked) return null;
    return { course, page, mdFile, htmlFile: state.currentFilename };
  }

  function setNotifPopoverOpen(open) {
    state.notifOpen = Boolean(open);
    if (state.notifOpen) {
      closeAllTopbarMenus();
    }
    els.notifPopover.classList.toggle("hidden", !state.notifOpen);
    els.notifBellBtn.classList.toggle("is-open", state.notifOpen);
    els.notifBellBtn.setAttribute("aria-expanded", String(state.notifOpen));
  }

  function clearGdocsOpTimers() {
    if (state.gdocsOpElapsedTimer) {
      clearInterval(state.gdocsOpElapsedTimer);
      state.gdocsOpElapsedTimer = null;
    }
    if (state.gdocsOpTimeoutTimer) {
      clearTimeout(state.gdocsOpTimeoutTimer);
      state.gdocsOpTimeoutTimer = null;
    }
  }

  function startGdocsOp(kind) {
    if (state.gdocsOpController) {
      state.gdocsOpAbortReason = "nav";
      clearGdocsOpTimers();
      const prevCtrl = state.gdocsOpController;
      state.gdocsOpController = null;
      try {
        prevCtrl.abort();
      } catch (_) {}
    } else {
      clearGdocsOpTimers();
    }

    const seq = ++state.gdocsCheckSeq;
    const controller = new AbortController();
    state.gdocsOpKind = kind;
    state.gdocsOpController = controller;
    state.gdocsOpAbortReason = "";
    state.gdocsOpTimeoutSec = 0;
    state.gdocsOpStartedAt = Date.now();
    state.gdocsChecking = kind === "check";
    state.gdocsSyncing = kind === "sync";
    state.gdocsOpElapsedTimer = window.setInterval(() => {
      if (state.gdocsChecking || state.gdocsSyncing) {
        renderNotificationBell();
      } else {
        clearGdocsOpTimers();
      }
    }, 1000);
    return { seq, controller };
  }

  function finishGdocsOp(seq, controller) {
    if (seq !== state.gdocsCheckSeq) return false;
    clearGdocsOpTimers();
    if (state.gdocsOpController === controller) {
      state.gdocsOpController = null;
    }
    state.gdocsOpKind = "";
    state.gdocsOpAbortReason = "";
    state.gdocsOpTimeoutSec = 0;
    state.gdocsOpStartedAt = 0;
    state.gdocsChecking = false;
    state.gdocsSyncing = false;
    return true;
  }

  function cancelActiveGdocsOp({ userInitiated = false } = {}) {
    const wasKind = state.gdocsOpKind || (state.gdocsSyncing ? "sync" : (state.gdocsChecking ? "check" : ""));
    const hadActive = Boolean(wasKind || state.gdocsOpController || state.gdocsOpElapsedTimer || state.gdocsOpTimeoutTimer);
    if (!hadActive) {
      return false;
    }

    state.gdocsCheckSeq += 1;
    state.gdocsOpAbortReason = userInitiated ? "user" : "nav";
    clearGdocsOpTimers();
    const ctrl = state.gdocsOpController;
    state.gdocsOpController = null;
    if (ctrl) {
      try {
        ctrl.abort();
      } catch (_) {}
    }
    state.gdocsOpKind = "";
    state.gdocsOpTimeoutSec = 0;
    state.gdocsOpStartedAt = 0;
    state.gdocsChecking = false;
    state.gdocsSyncing = false;
    state.mdSyncing = false;

    if (userInitiated) {
      const target = getLinkedGdocsTarget();
      if (target) {
        const prevChk =
          state.gdocsCheck &&
          state.gdocsCheck.courseCode === target.course.code &&
          state.gdocsCheck.mdFile === target.mdFile
            ? state.gdocsCheck.result
            : null;
        const isSync = wasKind === "sync";
        const msg = isSync
          ? "Sync canceled. Select Sync to try again."
          : "Check canceled. Select Check to try again.";
        state.gdocsCheck = {
          courseCode: target.course.code,
          mdFile: target.mdFile,
          htmlFile: target.htmlFile,
          result: {
            ok: false,
            linked: true,
            has_remote_changes: false,
            canceled: true,
            canceled_kind: isSync ? "sync" : "check",
            error: msg,
            error_display: msg,
            tab_label: (prevChk && prevChk.tab_label) || (target.page && target.page.label) || "",
            doc_url: (prevChk && prevChk.doc_url) || "",
            checked_at: new Date().toISOString(),
          },
        };
      }
      renderViewerSyncErrorBanner();
      renderMdSyncUi();
      renderNotificationBell();
      showToast(wasKind === "sync" ? "Google Doc sync canceled" : "Google Doc check canceled");
    }
    return true;
  }

  async function fetchGdocsJsonWithTimeout(url, options, timeoutMs, controller) {
    if (state.gdocsOpTimeoutTimer) {
      clearTimeout(state.gdocsOpTimeoutTimer);
      state.gdocsOpTimeoutTimer = null;
    }
    const timeoutSec = Math.round(timeoutMs / 1000);
    state.gdocsOpTimeoutSec = timeoutSec;
    let timedOut = false;
    const timerId = window.setTimeout(() => {
      timedOut = true;
      if (state.gdocsOpController === controller) {
        state.gdocsOpAbortReason = "timeout";
      }
      try {
        controller.abort();
      } catch (_) {}
    }, timeoutMs);
    state.gdocsOpTimeoutTimer = timerId;

    try {
      const res = await fetch(url, { ...options, signal: controller.signal });
      const data = await res.json();
      return { res, data };
    } catch (err) {
      if (
        timedOut ||
        (err && err.name === "AbortError" && state.gdocsOpController === controller && state.gdocsOpAbortReason === "timeout")
      ) {
        const timeoutErr = new Error(`Timed out after ${timeoutSec}s`);
        timeoutErr.isGdocsTimeout = true;
        timeoutErr.timeoutSec = timeoutSec;
        throw timeoutErr;
      }
      throw err;
    } finally {
      clearTimeout(timerId);
      if (state.gdocsOpTimeoutTimer === timerId) {
        state.gdocsOpTimeoutTimer = null;
      }
    }
  }

  function renderNotificationBell() {
    const target = getLinkedGdocsTarget();
    const chk =
      target &&
      state.gdocsCheck &&
      state.gdocsCheck.courseCode === target.course.code &&
      state.gdocsCheck.mdFile === target.mdFile
        ? state.gdocsCheck.result
        : null;
    const globalItems = (state.gdocsNotif && Array.isArray(state.gdocsNotif.items)) ? state.gdocsNotif.items : [];
    const currentGlobalItem = target
      ? globalItems.find((it) => it.course_code === target.course.code && it.md_file === target.mdFile) || null
      : null;
    const otherGdocsItems = globalItems
      .filter((it) => !(target && it.course_code === target.course.code && it.md_file === target.mdFile))
      .sort((a, b) => {
        const aSame = a.course_code === state.currentCourseCode ? 0 : 1;
        const bSame = b.course_code === state.currentCourseCode ? 0 : 1;
        if (aSame !== bSame) return aSame - bSame;
        return String(a.tab_label || a.page_label || "").localeCompare(String(b.tab_label || b.page_label || ""));
      });

    const hasRemote = Boolean((chk && chk.ok && chk.has_remote_changes) || (!chk && currentGlobalItem));
    const pushFailed = Boolean(chk && !chk.ok && chk.push_failed);
    const timedOut = Boolean(chk && !chk.ok && chk.timed_out);
    const canceled = Boolean(chk && !chk.ok && chk.canceled);
    const isError = pushFailed || timedOut;
    const missingBaseline = Boolean(chk && chk.ok && (chk.missing_baseline || chk.mode === "overwrite"));
    const direct = Boolean((chk && chk.has_direct_edits) || (!chk && currentGlobalItem && currentGlobalItem.has_direct_edits));
    const suggCount = Number((chk && chk.pending_suggestions_count) || (!chk && currentGlobalItem && currentGlobalItem.pending_suggestions_count) || 0);
    const hasAnyRemoteGdocs = hasRemote || otherGdocsItems.length > 0;
    const hasAnyGdocsConflicts = Boolean(
      (chk && Number(chk.conflicts_count || 0) > 0) ||
      globalItems.some((it) => Number(it.conflicts_count || 0) > 0)
    );

    const bpScan =
      state.blueprint.courseCode === state.currentCourseCode ? state.blueprint.scan : null;
    const bpCfg =
      state.blueprint.courseCode === state.currentCourseCode ? state.blueprint.config : null;
    const bpProposals = (bpScan && Array.isArray(bpScan.proposals) ? bpScan.proposals : []);
    const bpPending = bpProposals.filter((p) => p.status === "pending");
    const bpPendingHere = bpPending.filter((p) => p.page_filename === state.currentFilename);

    const totalAlerts = (hasRemote || isError ? 1 : 0) + otherGdocsItems.length + bpPending.length;
    const gdocsBusy = Boolean(state.gdocsChecking || state.gdocsSyncing);
    const canCancelGdocs = Boolean(gdocsBusy && state.gdocsOpController);
    els.notifBellBtn.classList.toggle("is-checking", Boolean(gdocsBusy || state.blueprint.scanning));
    els.notifBellBadge.classList.toggle("hidden", totalAlerts === 0);
    els.notifBellBadge.classList.toggle("is-amber", hasAnyRemoteGdocs && !isError && !hasAnyGdocsConflicts);
    els.notifBellBadge.textContent = totalAlerts > 99 ? "99+" : String(totalAlerts);
    els.notifBellBtn.title = totalAlerts > 0
      ? `Notifications (${totalAlerts} pending)`
      : "Notifications: Google Doc sync & Blueprint gap review";

    // Card 1: Google Doc sync
    els.notifGdocsCard.classList.toggle("is-alert", hasAnyRemoteGdocs && !isError);
    els.notifGdocsCard.classList.toggle("is-error", isError);
    els.notifGdocsDot.className = "notif-status-dot " + (
      isError
        ? "notif-status-dot--error"
        : (hasAnyRemoteGdocs || missingBaseline)
          ? "notif-status-dot--amber"
          : !target
            ? "notif-status-dot--muted"
            : canceled
              ? "notif-status-dot--muted"
              : chk && chk.ok
                ? "notif-status-dot--ok"
                : "notif-status-dot--muted"
    );

    if (!target) {
      els.notifGdocsText.textContent = "This page is not linked to a Google Doc tab.";
      if (els.notifGdocsBaselineNote) els.notifGdocsBaselineNote.classList.add("hidden");
      els.notifGdocsOpenLink.classList.add("hidden");
      els.notifGdocsCheckBtn.classList.add("hidden");
      els.notifGdocsSyncBtn.classList.add("hidden");
      if (els.notifGdocsCancelBtn) els.notifGdocsCancelBtn.classList.add("hidden");
    } else {
      els.notifGdocsCheckBtn.classList.remove("hidden");
      els.notifGdocsSyncBtn.classList.remove("hidden");
      els.notifGdocsCheckBtn.disabled = gdocsBusy;
      els.notifGdocsCheckBtn.textContent = state.gdocsChecking ? "Checking…" : "Check";
      els.notifGdocsSyncBtn.disabled = gdocsBusy;
      els.notifGdocsSyncBtn.textContent = state.gdocsSyncing
        ? "Syncing…"
        : pushFailed
          ? "Retry sync"
          : hasRemote
            ? "Review & sync"
            : "Sync";
      if (els.notifGdocsCancelBtn) {
        els.notifGdocsCancelBtn.classList.toggle("hidden", !canCancelGdocs);
      }
      if (chk && chk.doc_url) {
        els.notifGdocsOpenLink.href = chk.doc_url;
        els.notifGdocsOpenLink.classList.remove("hidden");
      } else {
        els.notifGdocsOpenLink.classList.add("hidden");
      }

      const checkedTimeStr = (() => {
        if (!chk || !chk.checked_at) return "";
        const d = new Date(chk.checked_at);
        if (Number.isNaN(d.getTime())) return "";
        return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" });
      })();
      const checkedSuffix = checkedTimeStr ? ` · Checked ${checkedTimeStr}` : "";
      const pushedSuffix = checkedTimeStr ? ` · ${checkedTimeStr}` : "";
      const rawTabTitle = (chk && chk.tab_label) || (target.page && target.page.label) || "";
      const tabTitle = rawTabTitle ? `“${rawTabTitle}”` : "the Google Doc";
      const elapsedSec = state.gdocsOpStartedAt
        ? Math.max(0, Math.floor((Date.now() - state.gdocsOpStartedAt) / 1000))
        : 0;
      const elapsedSuffix = elapsedSec > 0 ? ` (${elapsedSec}s)` : "";

      if (state.gdocsSyncing) {
        els.notifGdocsText.textContent = `Syncing ${tabTitle} with your local files…${elapsedSuffix}`;
      } else if (state.gdocsChecking) {
        els.notifGdocsText.textContent = `Checking ${tabTitle} for the latest edits…${elapsedSuffix}`;
      } else if (canceled) {
        els.notifGdocsText.textContent =
          chk.error_display ||
          (chk.canceled_kind === "sync"
            ? "Sync canceled. Select Sync to try again."
            : "Check canceled. Select Check to try again.");
      } else if (timedOut) {
        els.notifGdocsText.textContent =
          chk.error_display || chk.error || "Google Doc request timed out. Select Sync to try again.";
      } else if (pushFailed) {
        els.notifGdocsText.textContent = `Last Google Docs push failed: ${chk.error || "Unknown error"}${pushedSuffix}`;
      } else if (hasRemote) {
        const eff = chk || currentGlobalItem || {};
        const byName = (eff.last_modified_by || "").trim();
        const bySuffix = byName ? ` (last edited by ${byName})` : "";
        const editCount = Number(eff.remote_changes_count || 0) + Number(eff.conflicts_count || 0);
        const editLabel = editCount > 0
          ? `${editCount} edited section${editCount === 1 ? "" : "s"}`
          : "Edits";
        if (direct && suggCount > 0) {
          els.notifGdocsText.textContent = `${editLabel} and ${suggCount} pending suggestion${suggCount === 1 ? "" : "s"} detected in ${tabTitle}${bySuffix}${checkedSuffix}.`;
        } else if (direct) {
          els.notifGdocsText.textContent = `${editLabel} detected in ${tabTitle}${bySuffix}${checkedSuffix}.`;
        } else {
          els.notifGdocsText.textContent = `${suggCount || "Pending"} suggestion${suggCount === 1 ? "" : "s"} in ${tabTitle}${bySuffix}${checkedSuffix}.`;
        }
      } else if (chk && chk.ok && chk.last_push_written) {
        els.notifGdocsText.textContent = `Synced to ${tabTitle}${pushedSuffix}.`;
      } else if (chk && chk.ok) {
        els.notifGdocsText.textContent = `Up to date with ${tabTitle}${checkedSuffix}.`;
      } else if (chk && chk.error) {
        els.notifGdocsText.textContent = chk.error_display || `Could not check Google Doc: ${chk.error}`;
      } else {
        els.notifGdocsText.textContent = "Linked to Google Doc. Select Check to inspect for remote edits.";
      }

      if (els.notifGdocsBaselineNote) {
        if (missingBaseline && !isError && !canceled && !gdocsBusy) {
          els.notifGdocsBaselineNote.textContent =
            "No 3-way sync baseline found for this path — next push will overwrite the Google Doc tab.";
          els.notifGdocsBaselineNote.classList.remove("hidden");
        } else {
          els.notifGdocsBaselineNote.classList.add("hidden");
        }
      }
    }

    if (els.notifGdocsOtherList) {
      els.notifGdocsOtherList.innerHTML = "";
      if (otherGdocsItems.length > 0) {
        otherGdocsItems.forEach((item) => {
          const row = document.createElement("div");
          row.className = "home-notif-row";
          const main = document.createElement("div");
          main.className = "home-notif-row-main";
          const titleEl = document.createElement("span");
          titleEl.className = "home-notif-row-title";
          const tabName = item.tab_label || item.page_label || item.md_file;
          titleEl.textContent = item.course_code === state.currentCourseCode
            ? tabName
            : `${item.course_code}: ${tabName}`;
          titleEl.title = titleEl.textContent;
          const metaEl = document.createElement("span");
          metaEl.className = "home-notif-row-meta";
          metaEl.textContent = formatGdocsNotifMeta(item);
          main.append(titleEl, metaEl);

          const actions = document.createElement("div");
          actions.className = "home-notif-row-actions";
          const reviewBtn = document.createElement("button");
          reviewBtn.type = "button";
          reviewBtn.className = "btn btn-filled btn-xs";
          reviewBtn.textContent = "Review & sync";
          reviewBtn.addEventListener("click", () => {
            openGdocsNotificationItem(item);
          });
          actions.appendChild(reviewBtn);
          row.append(main, actions);
          els.notifGdocsOtherList.appendChild(row);
        });
        els.notifGdocsOtherList.classList.remove("hidden");
      } else {
        els.notifGdocsOtherList.classList.add("hidden");
      }
    }

    const activeCourse = getCourse(state.currentCourseCode);
    const driveInfo = activeCourse && activeCourse.drive_folder;
    if (els.notifDriveOpenLink && els.notifDriveConfigBtn) {
      if (driveInfo && driveInfo.linked && driveInfo.folder_url) {
        els.notifDriveOpenLink.href = driveInfo.folder_url;
        els.notifDriveOpenLink.classList.remove("hidden");
        els.notifDriveConfigBtn.textContent = "Edit Drive folder";
      } else {
        els.notifDriveOpenLink.classList.add("hidden");
        els.notifDriveConfigBtn.textContent = "Add Drive folder";
      }
      els.notifDriveConfigBtn.classList.toggle("hidden", !activeCourse);
    }

    // Card 2: Blueprint gap review
    els.notifBpCard.classList.toggle("is-info-alert", bpPending.length > 0);
    els.notifBpDot.className = "notif-status-dot " + (
      bpPending.length > 0
        ? "notif-status-dot--blue"
        : bpScan
          ? "notif-status-dot--ok"
          : "notif-status-dot--muted"
    );
    els.notifBpPill.classList.toggle("hidden", bpPending.length === 0);
    els.notifBpPill.textContent = `${bpPending.length} pending`;
    els.notifBpScanBtn.disabled = Boolean(state.blueprint.scanning);
    els.notifBpScanBtn.textContent = state.blueprint.scanning ? "Scanning…" : (bpScan ? "Rescan" : "Run scan");

    if (state.blueprint.scanning) {
      els.notifBpText.textContent = "Scanning Blueprint Google Doc and nested lesson subtabs…";
    } else if (bpScan) {
      const tabLabel = bpScan.tab_title || bpScan.tab_id || "Blueprint";
      if (bpPending.length === 0) {
        els.notifBpText.textContent = `All findings from “${tabLabel}” have been reviewed.`;
      } else {
        const herePart = bpPendingHere.length > 0 ? ` (${bpPendingHere.length} on this page)` : "";
        els.notifBpText.textContent = `${bpPending.length} proposed update${bpPending.length === 1 ? "" : "s"} from “${tabLabel}”${herePart}.`;
      }
    } else if (bpCfg && bpCfg.doc_id) {
      const tabLabel = bpCfg.tab_title || bpCfg.tab_id || "linked blueprint";
      els.notifBpText.textContent = `Ready to compare against “${tabLabel}”. Run a scan to check for gaps.`;
    } else {
      els.notifBpText.textContent = "Connect a Technical Architect Blueprint Google Doc to scan for lesson gaps.";
    }

    els.notifBpPreview.innerHTML = "";
    const previewItems = (bpPendingHere.length > 0 ? bpPendingHere : bpPending).slice(0, 2);
    if (previewItems.length > 0 && !state.blueprint.scanning) {
      els.notifBpPreview.classList.remove("hidden");
      previewItems.forEach((item) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "notif-bp-preview-item";
        const titleSpan = document.createElement("span");
        titleSpan.textContent = item.title;
        const pageSpan = document.createElement("span");
        pageSpan.className = "notif-bp-preview-page";
        pageSpan.textContent = item.page_label || "Course";
        btn.appendChild(titleSpan);
        btn.appendChild(pageSpan);
        btn.addEventListener("click", () => {
          setNotifPopoverOpen(false);
          openBlueprintPage(state.currentCourseCode, {
            pageFilter: item.page_filename === state.currentFilename ? item.page_filename : "all",
            pushHash: true,
          });
        });
        els.notifBpPreview.appendChild(btn);
      });
    } else {
      els.notifBpPreview.classList.add("hidden");
    }
  }

  function renderGdocsRemoteBanner() {
    renderNotificationBell();
  }

  async function checkGdocsForCurrentPage({ manual = false, force = false } = {}) {
    const target = getLinkedGdocsTarget();
    if (!target) {
      cancelActiveGdocsOp({ userInitiated: false });
      state.gdocsCheck = null;
      renderNotificationBell();
      if (manual) {
        showToast("This page is not linked to a Google Doc tab");
      }
      return null;
    }

    const now = Date.now();
    const sameTarget =
      state.gdocsCheck &&
      state.gdocsCheck.courseCode === target.course.code &&
      state.gdocsCheck.mdFile === target.mdFile;

    if (!force && !manual && sameTarget && now - state.lastGdocsCheckAt < 15000) {
      renderNotificationBell();
      return state.gdocsCheck.result;
    }
    if (state.gdocsSyncing) {
      return null;
    }
    if (state.gdocsChecking && !manual) {
      return null;
    }

    const prevChk = sameTarget ? state.gdocsCheck.result : null;
    const prevTabLabel = (prevChk && prevChk.tab_label) || (target.page && target.page.label) || "";
    const prevDocUrl = (prevChk && prevChk.doc_url) || "";

    const { seq, controller } = startGdocsOp("check");
    state.lastGdocsCheckAt = now;
    renderNotificationBell();

    try {
      const url = `/api/courses/${encodeURIComponent(target.course.code)}/gdocs/check?file=${encodeURIComponent(target.mdFile)}&t=${Date.now()}`;
      const { data } = await fetchGdocsJsonWithTimeout(
        url,
        { cache: "no-store" },
        GDOCS_CHECK_CLIENT_TIMEOUT_MS,
        controller
      );
      if (seq !== state.gdocsCheckSeq) return null;
      if (state.currentCourseCode !== target.course.code || state.currentFilename !== target.htmlFile) {
        return null;
      }

      const normalizedData = { ...data };
      if (!normalizedData.tab_label && prevTabLabel) normalizedData.tab_label = prevTabLabel;
      if (!normalizedData.doc_url && prevDocUrl) normalizedData.doc_url = prevDocUrl;
      if (!normalizedData.ok && normalizedData.timed_out) {
        const baseErr = (normalizedData.error || "Google Doc check timed out").replace(/\.$/, "");
        normalizedData.error_display = `${baseErr}. Select Check to try again.`;
      }

      state.gdocsCheck = {
        courseCode: target.course.code,
        mdFile: target.mdFile,
        htmlFile: target.htmlFile,
        result: normalizedData,
      };
      syncLocalGdocsNotifItem(target.course.code, target.mdFile, target.htmlFile, normalizedData);
      if (manual || normalizedData.timed_out) {
        if (!normalizedData.ok) {
          showToast(normalizedData.error || "Could not check Google Doc", { duration: 5000, dismissible: true });
        } else if (normalizedData.has_remote_changes) {
          const cnt = Number(normalizedData.remote_changes_count || 0) + Number(normalizedData.conflicts_count || 0);
          showToast(
            cnt > 0
              ? `Found ${cnt} edited section${cnt === 1 ? "" : "s"} in the Google Doc`
              : "Edits detected in the Google Doc"
          );
        } else {
          showToast("Up to date with Google Doc");
        }
      }
      return normalizedData;
    } catch (err) {
      if (seq === state.gdocsCheckSeq) {
        const isTimeout = Boolean(err && err.isGdocsTimeout);
        const errMsg = isTimeout
          ? `Google Doc check timed out after ${err.timeoutSec}s. Select Check to try again.`
          : (err.message || "Network error");
        state.gdocsCheck = {
          courseCode: target.course.code,
          mdFile: target.mdFile,
          htmlFile: target.htmlFile,
          result: {
            ok: false,
            linked: true,
            has_remote_changes: false,
            timed_out: isTimeout,
            error: errMsg,
            error_display: isTimeout ? errMsg : "",
            tab_label: prevTabLabel,
            doc_url: prevDocUrl,
            checked_at: new Date().toISOString(),
          },
        };
        if (isTimeout) {
          showToast(`Google Doc check timed out after ${err.timeoutSec}s`, { duration: 5000, dismissible: true });
        } else if (manual) {
          showToast(`Could not check Google Doc (${err.message})`);
        }
      }
      return null;
    } finally {
      if (finishGdocsOp(seq, controller)) {
        renderNotificationBell();
      }
    }
  }

  function exitGdocsVisualReview({ rerenderMarkdown = true } = {}) {
    const hadReview = Boolean(state.gdocsReview);
    state.gdocsReview = null;
    if (els.mdGdocsReviewBar) {
      els.mdGdocsReviewBar.classList.add("hidden");
    }
    if (els.splitLeftLabel && state.splitLeftMode === "markdown") {
      els.splitLeftLabel.textContent = "Local Markdown";
    }
    if (hadReview && rerenderMarkdown && state.markdownData) {
      els.markdownRendered.innerHTML = renderMarkdownToHtml(state.markdownData.content || "");
      els.markdownRendered.classList.remove("hidden");
      els.markdownEmpty.classList.add("hidden");
    }
    scheduleSplitHeaderSync();
  }

  function scrollRightPreviewToGdocsChange(change) {
    if (!change || !els.pageFrame) return;
    try {
      const doc = els.pageFrame.contentDocument;
      if (!doc || !doc.body) return;
      const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      const snippetKey = norm(change.snippet).slice(0, 48);
      const headingKey = norm(change.heading);

      let targetEl = null;
      if (snippetKey.length >= 16) {
        const candidates = doc.body.querySelectorAll("p, li, td, th, blockquote, h1, h2, h3, h4");
        for (const el of candidates) {
          const txt = norm(el.textContent);
          if (txt && txt.includes(snippetKey.slice(0, 32))) {
            targetEl = el;
            break;
          }
        }
      }
      if (!targetEl && headingKey.length >= 3) {
        const headings = doc.body.querySelectorAll("h1, h2, h3, h4, h5, h6");
        for (const h of headings) {
          const hTxt = norm(h.textContent);
          if (hTxt && (hTxt === headingKey || hTxt.includes(headingKey) || headingKey.includes(hTxt))) {
            targetEl = h;
            break;
          }
        }
      }
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    } catch (_) {}
  }

  function focusGdocsReviewChange(index) {
    const rev = state.gdocsReview;
    if (!rev) return;
    const total = (rev.changes || []).length;
    if (total === 0) {
      if (els.mdGdocsStepper) els.mdGdocsStepper.classList.add("hidden");
      return;
    }
    if (els.mdGdocsStepper) els.mdGdocsStepper.classList.remove("hidden");
    const wrapped = ((index % total) + total) % total;
    rev.activeIdx = wrapped;

    if (els.mdGdocsPos) els.mdGdocsPos.textContent = `${wrapped + 1} / ${total}`;
    if (els.mdGdocsPrevBtn) els.mdGdocsPrevBtn.disabled = total <= 1;
    if (els.mdGdocsNextBtn) els.mdGdocsNextBtn.disabled = total <= 1;

    els.markdownRendered.querySelectorAll(".is-active-change").forEach((el) => {
      el.classList.remove("is-active-change");
    });
    const el = els.markdownRendered.querySelector(`[data-gdocs-change-idx="${wrapped}"]`);
    if (el) {
      el.classList.add("is-active-change");
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    scrollRightPreviewToGdocsChange(rev.changes[wrapped]);
  }

  function renderGdocsVisualReview() {
    const rev = state.gdocsReview;
    if (!rev || !els.mdGdocsReviewBar) return;

    const origMd = (rev.markdown && rev.markdown.original) || "";
    const propMd = (rev.markdown && rev.markdown.modified) || origMd;
    const tracked = renderMarkdownTrackedDiff(origMd, propMd);
    rev.changes = tracked.changes || [];

    els.markdownRendered.innerHTML = tracked.html;
    els.markdownRendered.classList.remove("hidden");
    els.markdownEmpty.classList.add("hidden");

    const chk = rev.check || {};
    const who = (chk.last_modified_by || "").trim();
    const whenIso = chk.last_modified_time || "";
    const whenFormatted = whenIso ? formatShortDateTime(whenIso) : "";
    const changeCount = rev.changes.length;
    const countLabel = changeCount > 0
      ? `${changeCount} change${changeCount === 1 ? "" : "s"} highlighted`
      : "Formatting or suggestion update";

    els.mdGdocsReviewWho.textContent = who
      ? `Edited in Google Docs by ${who}`
      : "Edited in Google Docs";
    const metaParts = [];
    if (whenFormatted) metaParts.push(whenFormatted);
    metaParts.push(countLabel);
    els.mdGdocsReviewWhen.textContent = metaParts.join(" · ");

    const docUrl = chk.doc_url || (rev.markdown && rev.markdown.gdocs && rev.markdown.gdocs.doc_url) || "";
    if (docUrl) {
      els.mdGdocsReviewDocLink.href = docUrl;
      els.mdGdocsReviewDocLink.classList.remove("hidden");
    } else {
      els.mdGdocsReviewDocLink.classList.add("hidden");
    }

    const htmlUnmatched = (rev.html && Array.isArray(rev.html.unmatched)) ? rev.html.unmatched : [];
    const pendingSugg = Number(chk.pending_suggestions_count || 0);
    const notes = [];
    if (pendingSugg > 0) {
      notes.push(`${pendingSugg} pending suggestion${pendingSugg === 1 ? "" : "s"} in Google Docs — accept or reject in Google Docs before syncing.`);
    }
    if (htmlUnmatched.length > 0 && pendingSugg === 0) {
      if (rev.html && !rev.html.changed) {
        notes.push(
          `Could not auto-apply ${htmlUnmatched.length} structural edit${htmlUnmatched.length === 1 ? "" : "s"} to the HTML lesson (click View code diff for details). Applying now will update Markdown only.`
        );
      } else {
        notes.push(
          `${htmlUnmatched.length} structural edit${htmlUnmatched.length === 1 ? "" : "s"} could not be mirrored automatically — click View code diff to inspect.`
        );
      }
    }
    if (notes.length > 0) {
      els.mdGdocsReviewNote.textContent = notes.join(" ");
      els.mdGdocsReviewNote.classList.remove("hidden");
    } else {
      els.mdGdocsReviewNote.classList.add("hidden");
    }

    const canApply = Boolean(
      (rev.markdown && rev.markdown.changed) || (rev.html && rev.html.available && rev.html.changed)
    );
    els.mdGdocsApplyBtn.disabled = rev.applying || !canApply;
    els.mdGdocsApplyBtn.textContent = rev.applying
      ? "Applying to lesson…"
      : (rev.html && rev.html.changed ? "Apply to lesson" : "Sync Markdown only");
    els.mdGdocsCodeDiffBtn.disabled = rev.applying;
    els.mdGdocsExitBtn.disabled = rev.applying;

    els.mdGdocsReviewBar.classList.remove("hidden");
    scheduleSplitHeaderSync();

    if (rev.changes.length > 0) {
      window.requestAnimationFrame(() => focusGdocsReviewChange(0));
    } else if (els.mdGdocsStepper) {
      els.mdGdocsStepper.classList.add("hidden");
    }
  }

  function openCodeDiffFromGdocsReview() {
    const rev = state.gdocsReview;
    if (!rev || rev.applying) return;
    showUnifiedDiffModal({
      direction: "gdocs_pull",
      courseCode: rev.courseCode,
      activeTab: rev.html && rev.html.changed ? "html" : "markdown",
      html: rev.html,
      markdown: rev.markdown,
      saving: false,
    });
  }

  async function applyGdocsVisualReview() {
    const rev = state.gdocsReview;
    if (!rev || rev.applying) return;

    const wantHtml = Boolean(rev.html && rev.html.available && rev.html.changed);
    const wantMd = Boolean(rev.markdown && rev.markdown.available && rev.markdown.changed);
    if (!wantHtml && !wantMd) {
      exitGdocsVisualReview({ rerenderMarkdown: true });
      return;
    }

    rev.applying = true;
    els.mdGdocsApplyBtn.disabled = true;
    els.mdGdocsApplyBtn.textContent = "Applying to lesson…";
    els.mdGdocsCodeDiffBtn.disabled = true;
    els.mdGdocsExitBtn.disabled = true;

    const savedParts = [];
    let courseMapNote = "";
    try {
      if (wantHtml) {
        const res = await fetch(`/api/courses/${encodeURIComponent(rev.courseCode)}/html`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            file: rev.html.filename,
            content: rev.html.modified,
            expected_sha256: rev.html.sha256,
            force: false,
          }),
        });
        const payload = await res.json();
        if (res.status === 409 && payload.code === "disk_conflict") {
          rev.applying = false;
          renderGdocsVisualReview();
          openConflictModal({
            kind: "disk",
            fileKind: "html",
            courseCode: rev.courseCode,
            filename: rev.html.filename,
            diskData: payload,
            localDraft: rev.html.modified,
            syncGdocs: false,
          });
          return;
        }
        if (!res.ok) throw new Error(payload.error || `HTML save HTTP ${res.status}`);

        if (payload.file && rev.html.filename === state.currentFilename) {
          state.htmlData = payload.file;
          state.htmlDraft = payload.file.content || "";
          els.htmlEditor.value = state.htmlDraft;
          updateHtmlMetaBar(payload.file);
          updateHtmlDirtyUi();
        }
        savedParts.push("HTML");
        const cmSync = payload.course_map_sync;
        if (cmSync && cmSync.updated) {
          state.courseMap.draft = null;
          savedParts.push("Course Map");
          courseMapNote = " and updated Course Map";
        }
      }

      if (wantMd) {
        const res = await fetch(`/api/courses/${encodeURIComponent(rev.courseCode)}/markdown/sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            file: rev.markdown.filename,
            prefer: "remote",
          }),
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.error || `Google Doc sync HTTP ${res.status}`);

        const sync = payload.sync || {};
        if (sync.ok) {
          state.gdocsReview = null;
          if (els.mdGdocsReviewBar) els.mdGdocsReviewBar.classList.add("hidden");
          if (payload.file) {
            const course = getCourse(rev.courseCode);
            const currentPage = course ? course.pages.find((p) => p.filename === state.currentFilename) : null;
            const isMatched = Boolean(currentPage && currentPage.markdown_file === rev.markdown.filename);
            applyMarkdownPayload(payload.file, { isMatched, scrollTop: false });
          }
          state.mdSyncState = { kind: "synced", text: "Google Doc synced", sync };
          state.gdocsCheck = {
            courseCode: rev.courseCode,
            mdFile: rev.markdown.filename,
            htmlFile: state.currentFilename || "",
            result: {
              ok: true,
              linked: true,
              has_remote_changes: false,
              tab_label: (rev.check && rev.check.tab_label) || "",
              doc_url: (rev.check && rev.check.doc_url) || "",
              checked_at: new Date().toISOString(),
            },
          };
          clearGlobalGdocsNotifItem(rev.courseCode, rev.markdown.filename);
          renderMdSyncUi();
          renderNotificationBell();
          savedParts.push("Markdown");
        } else {
          rev.applying = false;
          renderGdocsVisualReview();
          openConflictModal({
            kind: "gdocs",
            fileKind: "markdown",
            courseCode: rev.courseCode,
            filename: rev.markdown.filename,
            sync,
          });
          return;
        }
      } else {
        exitGdocsVisualReview({ rerenderMarkdown: true });
      }

      if (wantHtml && state.currentCourseCode === rev.courseCode && state.currentFilename === rev.html.filename) {
        const course = getCourse(rev.courseCode);
        if (course) {
          const freshUrl = `${getPageUrl(course, rev.html.filename)}?t=${Date.now()}`;
          els.pageFrame.src = freshUrl;
        }
      }
      scheduleSplitHeaderSync();
      await fetchCourses({ silent: true });
      if (state.currentCourseCode) renderViewerChrome();
      showToast(`Applied Google Doc edits to ${savedParts.join(" + ")}${courseMapNote}`);
    } catch (err) {
      rev.applying = false;
      renderGdocsVisualReview();
      showToast(`Could not apply Google Doc edits (${err.message})`);
    }
  }

  async function syncGdocsFromNotifications() {
    const target = getLinkedGdocsTarget();
    if (!target) {
      showToast("This page is not linked to a Google Doc tab");
      return;
    }
    if (state.gdocsChecking || state.gdocsSyncing) {
      return;
    }
    if (!confirmDiscardUnsaved({ checkHtml: true, checkInline: true, checkSwap: true, actionLabel: "sync with Google Docs" })) {
      return;
    }

    const prevChk =
      state.gdocsCheck &&
      state.gdocsCheck.courseCode === target.course.code &&
      state.gdocsCheck.mdFile === target.mdFile
        ? state.gdocsCheck.result
        : null;
    const prevTabLabel = (prevChk && prevChk.tab_label) || (target.page && target.page.label) || "";
    const prevDocUrl = (prevChk && prevChk.doc_url) || "";

    const { seq, controller } = startGdocsOp("sync");
    state.lastGdocsCheckAt = Date.now();
    renderNotificationBell();

    try {
      const { res, data } = await fetchGdocsJsonWithTimeout(
        `/api/courses/${encodeURIComponent(target.course.code)}/gdocs/propose`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            markdown_file: target.mdFile,
            html_file: target.htmlFile,
          }),
        },
        GDOCS_PROPOSE_CLIENT_TIMEOUT_MS,
        controller
      );
      if (seq !== state.gdocsCheckSeq) return;
      if (!res.ok || !data.ok) {
        if (res.status === 504 || data.timed_out) {
          const timeoutErr = new Error(data.error || "Google Doc sync timed out");
          timeoutErr.isGdocsTimeout = true;
          timeoutErr.serverMessage = data.error || "Google Doc sync timed out";
          throw timeoutErr;
        }
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      if (data.check) {
        state.gdocsCheck = {
          courseCode: target.course.code,
          mdFile: target.mdFile,
          htmlFile: target.htmlFile,
          result: data.check,
        };
      }

      if (data.has_changes) {
        const htmlEntry = data.html && data.html.available
          ? { ...data.html, modified: data.html.proposed }
          : null;
        const mdEntry = data.markdown && data.markdown.available
          ? { ...data.markdown, modified: data.markdown.proposed }
          : null;

        state.gdocsReview = {
          courseCode: target.course.code,
          mdFile: target.mdFile,
          htmlFile: target.htmlFile,
          check: data.check || {},
          markdown: mdEntry,
          html: htmlEntry,
          changes: [],
          activeIdx: 0,
          applying: false,
        };

        setNotifPopoverOpen(false);
        state.splitLeftMode = "markdown";
        try {
          window.localStorage.setItem("crh-split-left-mode", "markdown");
        } catch (_) {}
        state.manualMarkdownOverride = false;
        state.currentMarkdownFile = target.mdFile;

        if (!state.splitOpen) {
          setSplitOpen(true, { announce: false });
        } else {
          syncSplitScreenView(target.course, { forceReloadMd: false, resetOverride: true });
        }

        if (els.splitLeftLabel) {
          els.splitLeftLabel.textContent = "Google Doc review";
        }
        renderGdocsVisualReview();

        const who = (data.check && data.check.last_modified_by) ? ` by ${data.check.last_modified_by}` : "";
        const changeCnt = (state.gdocsReview && Array.isArray(state.gdocsReview.changes))
          ? state.gdocsReview.changes.length
          : 0;
        const editPart = changeCnt > 0
          ? `${changeCnt} Google Doc edit${changeCnt === 1 ? "" : "s"}`
          : "Google Doc edits";
        const applyLabel = (htmlEntry && htmlEntry.changed) ? "Apply to lesson" : "Sync Markdown only";
        showToast(`Reviewing ${editPart}${who} — click ${applyLabel} to save`, { duration: 6000, dismissible: true });
        return;
      }

      // No remote edits to review: run a direct sync now (pushes local Markdown changes or confirms up to date)
      const { res: syncRes, data: payload } = await fetchGdocsJsonWithTimeout(
        `/api/courses/${encodeURIComponent(target.course.code)}/markdown/sync`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            file: target.mdFile,
            prefer: "",
          }),
        },
        GDOCS_SYNC_CLIENT_TIMEOUT_MS,
        controller
      );
      if (seq !== state.gdocsCheckSeq) return;
      if (!syncRes.ok) throw new Error(payload.error || `Google Doc sync HTTP ${syncRes.status}`);

      const sync = payload.sync || { ok: false, status: "error", summary: payload.error || "Sync failed." };
      if (
        payload.file &&
        state.markdownData &&
        state.markdownData.filename === target.mdFile &&
        state.markdownData.course_code === target.course.code
      ) {
        const currentPage = target.course.pages.find((p) => p.filename === state.currentFilename);
        const isMatched = Boolean(currentPage && currentPage.markdown_file === target.mdFile);
        applyMarkdownPayload(payload.file, { isMatched, scrollTop: false });
      }

      if (sync.ok) {
        exitGdocsVisualReview({ rerenderMarkdown: true });
        state.mdSyncState = { kind: "synced", text: "Google Doc synced", sync };
        const prevCheck = (data && data.check) || (state.gdocsCheck && state.gdocsCheck.result) || {};
        const fileGdocs = (payload.file && payload.file.gdocs) || {};
        state.gdocsCheck = {
          courseCode: target.course.code,
          mdFile: target.mdFile,
          htmlFile: target.htmlFile,
          result: {
            ok: true,
            linked: true,
            has_remote_changes: false,
            tab_label: prevCheck.tab_label || fileGdocs.tab_label || prevTabLabel,
            doc_url: prevCheck.doc_url || fileGdocs.doc_url || prevDocUrl,
            checked_at: new Date().toISOString(),
          },
        };
        renderMdSyncUi();
        renderNotificationBell();
        showToast(sync.summary || "Synced with Google Doc");
      } else if (
        sync.status === "conflict" ||
        sync.status === "orphan_risk" ||
        sync.status === "pending_suggestions"
      ) {
        state.mdSyncState = { kind: "warning", text: "Sync conflict", sync };
        renderMdSyncUi();
        setNotifPopoverOpen(false);
        openConflictModal({
          kind: "gdocs",
          fileKind: "markdown",
          courseCode: target.course.code,
          filename: target.mdFile,
          sync,
        });
      } else {
        const errMsg = sync.raw_error || sync.summary || "Google Docs sync failed";
        const isTimedOut = Boolean(sync.timed_out || sync.status === "timeout");
        state.mdSyncState = { kind: "error", text: "Sync error", bannerText: errMsg, sync };
        state.gdocsCheck = {
          courseCode: target.course.code,
          mdFile: target.mdFile,
          htmlFile: target.htmlFile,
          result: {
            ok: false,
            linked: true,
            has_remote_changes: false,
            timed_out: isTimedOut,
            error: errMsg,
            error_display: isTimedOut
              ? `${errMsg.replace(/\.$/, "")}. Select Sync to try again.`
              : "",
            tab_label: sync.tab_label || prevTabLabel,
            doc_url: sync.doc_url || prevDocUrl,
            checked_at: new Date().toISOString(),
          },
        };
        renderMdSyncUi();
        showToast(
          isTimedOut ? (sync.summary || "Google Doc sync timed out") : `Could not sync Google Doc (${errMsg})`,
          { duration: 5000, dismissible: true }
        );
      }
    } catch (err) {
      if (seq === state.gdocsCheckSeq) {
        const isTimeout = Boolean(err && err.isGdocsTimeout);
        const errMsg = isTimeout
          ? (err.serverMessage
              ? `${err.serverMessage.replace(/\.$/, "")}. Select Sync to try again.`
              : `Google Doc sync timed out after ${err.timeoutSec}s. Select Sync to try again.`)
          : (err.message || "Could not sync Google Doc");
        state.gdocsCheck = {
          courseCode: target.course.code,
          mdFile: target.mdFile,
          htmlFile: target.htmlFile,
          result: {
            ok: false,
            linked: true,
            has_remote_changes: false,
            timed_out: isTimeout,
            error: errMsg,
            error_display: isTimeout ? errMsg : "",
            tab_label: prevTabLabel,
            doc_url: prevDocUrl,
            checked_at: new Date().toISOString(),
          },
        };
        showToast(
          isTimeout
            ? (err.timeoutSec ? `Google Doc sync timed out after ${err.timeoutSec}s` : (err.serverMessage || "Google Doc sync timed out"))
            : `Could not sync Google Doc (${err.message})`,
          { duration: 5000, dismissible: true }
        );
      }
    } finally {
      if (finishGdocsOp(seq, controller)) {
        renderNotificationBell();
      }
    }
  }

  // --- Dedicated Blueprint Gap Review Page ---
  async function fetchBlueprintReview(courseCode) {
    if (!courseCode) return null;
    state.blueprint.loading = true;
    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/blueprint-review`, { cache: "no-store" });
      const data = await res.json();
      if (!res.ok || !data.ok) return null;
      if (state.currentCourseCode !== courseCode && state.blueprint.courseCode !== courseCode) return null;
      state.blueprint.courseCode = courseCode;
      state.blueprint.config = data.config || {};
      state.blueprint.scan = data.scan || null;
      state.blueprint.tabs = (data.scan && Array.isArray(data.scan.available_tabs)) ? data.scan.available_tabs : [];
      renderNotificationBell();
      if (state.blueprint.open) {
        syncBlueprintInputsFromState();
        renderBlueprintPage();
      }
      return data;
    } catch (_) {
      return null;
    } finally {
      state.blueprint.loading = false;
    }
  }

  function setBpStatus(message, kind = "") {
    if (!message) {
      els.bpStatusBanner.classList.add("hidden");
      els.bpStatusText.textContent = "";
      return;
    }
    els.bpStatusBanner.classList.remove("hidden", "is-success", "is-error", "is-warning");
    if (kind) els.bpStatusBanner.classList.add(`is-${kind}`);
    els.bpStatusText.textContent = message;
  }

  function populateBlueprintTabSelect(tabs, selectedTabId, fallbackTitle = "") {
    els.bpTabSelect.innerHTML = "";
    if (!tabs || tabs.length === 0) {
      const opt = document.createElement("option");
      opt.value = selectedTabId || "";
      opt.textContent = fallbackTitle || (selectedTabId ? `Linked tab (${selectedTabId})` : "Paste URL and click Load tabs or Run scan");
      els.bpTabSelect.appendChild(opt);
      return;
    }
    tabs.forEach((t) => {
      const opt = document.createElement("option");
      opt.value = t.tab_id;
      const prefix = Number(t.nesting || 0) > 0 ? "↳ " : "";
      opt.textContent = `${prefix}${t.title || t.tab_id}`;
      if (t.tab_id === selectedTabId) opt.selected = true;
      els.bpTabSelect.appendChild(opt);
    });
  }

  function openBlueprintPage(courseCode, { pageFilter = null, statusFilter = null, pushHash = true } = {}) {
    const code = courseCode || state.currentCourseCode;
    const course = getCourse(code);
    if (!course) return;
    if (!confirmDiscardUnsaved({ checkHtml: true, checkInline: true, checkSwap: true, actionLabel: "open Blueprint gap review" })) {
      return;
    }

    setNotifPopoverOpen(false);
    if (state.currentCourseCode === course.code && state.currentFilename) {
      state.blueprint.returnFilename = state.currentFilename;
    } else if (!state.blueprint.returnFilename || state.blueprint.courseCode !== course.code) {
      state.blueprint.returnFilename = course.default_page || (course.pages[0] && course.pages[0].filename) || "";
    }

    const switchingCourse = state.blueprint.courseCode !== course.code;
    state.currentCourseCode = course.code;
    state.blueprint.open = true;
    state.blueprint.courseCode = course.code;
    if (switchingCourse) {
      state.blueprint.pageFilter = "all";
      state.blueprint.statusFilter = "pending";
      state.blueprint.modeFilter = "all";
    }
    if (pageFilter) state.blueprint.pageFilter = pageFilter;
    if (statusFilter) state.blueprint.statusFilter = statusFilter;

    els.homeView.classList.add("hidden");
    els.viewerView.classList.add("hidden");
    els.blueprintView.classList.remove("hidden");
    document.title = `Blueprint gap review · ${course.title}`;

    els.bpCourseTitle.textContent = course.title;
    els.bpCourseCode.textContent = course.display_code || course.code;
    const retPage = course.pages.find((p) => p.filename === state.blueprint.returnFilename);
    els.bpBackLabel.textContent = retPage ? `Back to ${retPage.label}` : "Back to course";
    const bpHash = `#/blueprint/${encodeURIComponent(course.code)}`;
    els.bpNewtabLink.href = `/${bpHash}`;

    if (pushHash && window.location.hash !== bpHash) {
      window.history.pushState(null, "", bpHash);
    }

    setBpStatus("");
    if (switchingCourse || !state.blueprint.config) {
      syncBlueprintInputsFromState();
      renderBlueprintPage();
      fetchBlueprintReview(course.code);
    } else {
      syncBlueprintInputsFromState();
      renderBlueprintPage();
    }
  }

  function leaveBlueprintPage() {
    state.blueprint.open = false;
    els.blueprintView.classList.add("hidden");
  }

  function backToCourseFromBlueprint() {
    const code = state.blueprint.courseCode || state.currentCourseCode;
    const course = getCourse(code);
    if (!course) {
      navigateHome();
      return;
    }
    const targetFile = state.blueprint.returnFilename || course.default_page;
    leaveBlueprintPage();
    selectPage(course.code, targetFile, { pushHash: true });
  }

  function syncBlueprintInputsFromState() {
    const cfg = state.blueprint.config || {};
    const scan = state.blueprint.scan || null;
    const docUrl = (scan && scan.doc_url) || cfg.doc_url || "";
    const tabId = (scan && scan.tab_id) || cfg.tab_id || "";
    const tabTitle = (scan && scan.tab_title) || cfg.tab_title || "";
    els.bpDocUrl.value = docUrl;
    els.bpIncludeSubtabs.checked = scan ? Boolean(scan.include_subtabs) : cfg.include_subtabs !== false;
    populateBlueprintTabSelect(state.blueprint.tabs, tabId, tabTitle);
    if (docUrl) {
      els.bpOpenDocLink.href = docUrl;
      els.bpOpenDocLink.classList.remove("hidden");
    } else {
      els.bpOpenDocLink.classList.add("hidden");
    }
  }

  async function loadBlueprintTabs() {
    const courseCode = state.blueprint.courseCode || state.currentCourseCode;
    if (!courseCode || state.blueprint.loadingTabs) return;
    const docUrl = els.bpDocUrl.value.trim();
    if (!docUrl) {
      setBpStatus("Paste a Google Docs URL first.", "warning");
      return;
    }
    state.blueprint.loadingTabs = true;
    els.bpLoadTabsBtn.disabled = true;
    els.bpLoadTabsBtn.textContent = "Loading…";
    setBpStatus("");
    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/blueprint-review/tabs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc_url: docUrl }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      state.blueprint.tabs = data.tabs || [];
      populateBlueprintTabSelect(state.blueprint.tabs, data.selected_tab_id || "");
      setBpStatus(`Loaded ${state.blueprint.tabs.length} tabs from the Blueprint Google Doc.`, "success");
    } catch (err) {
      setBpStatus(`Could not load tabs: ${err.message}`, "error");
    } finally {
      state.blueprint.loadingTabs = false;
      els.bpLoadTabsBtn.disabled = false;
      els.bpLoadTabsBtn.textContent = "Load tabs";
    }
  }

  async function runBlueprintScan({ fromBell = false } = {}) {
    const courseCode = state.blueprint.courseCode || state.currentCourseCode;
    if (!courseCode || state.blueprint.scanning) return;
    state.blueprint.scanning = true;
    els.bpScanBtn.disabled = true;
    els.bpScanBtnLabel.textContent = "Scanning…";
    els.bpLoadingState.classList.remove("hidden");
    setBpStatus("");
    renderNotificationBell();

    const docUrl = state.blueprint.open
      ? els.bpDocUrl.value.trim()
      : ((state.blueprint.config && state.blueprint.config.doc_url) || "");
    const tabId = state.blueprint.open
      ? els.bpTabSelect.value.trim()
      : ((state.blueprint.config && state.blueprint.config.tab_id) || "");
    const includeSubtabs = state.blueprint.open
      ? Boolean(els.bpIncludeSubtabs.checked)
      : true;

    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/blueprint-review/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          doc_url: docUrl,
          tab_id: tabId,
          include_subtabs: includeSubtabs,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);

      state.blueprint.courseCode = courseCode;
      state.blueprint.config = data.config || {};
      state.blueprint.scan = data.scan || null;
      state.blueprint.tabs = (data.scan && Array.isArray(data.scan.available_tabs)) ? data.scan.available_tabs : state.blueprint.tabs;
      syncBlueprintInputsFromState();
      renderNotificationBell();
      if (state.blueprint.open) {
        renderBlueprintPage();
      }

      const pendingCount = Number((data.scan && data.scan.counts && data.scan.counts.pending) || 0);
      const subCount = (data.scan && Array.isArray(data.scan.subtabs_scanned)) ? data.scan.subtabs_scanned.length : 0;
      const msg = `Scan complete (${subCount} lesson subtab${subCount === 1 ? "" : "s"} inspected): ${pendingCount} pending proposal${pendingCount === 1 ? "" : "s"}.`;
      setBpStatus(msg, "success");
      if (fromBell) {
        showToast(msg);
      }
    } catch (err) {
      setBpStatus(`Scan failed: ${err.message}`, "error");
      if (fromBell) {
        showToast(`Blueprint scan failed: ${err.message}`);
      }
    } finally {
      state.blueprint.scanning = false;
      els.bpScanBtn.disabled = false;
      els.bpScanBtnLabel.textContent = "Run scan";
      els.bpLoadingState.classList.add("hidden");
      renderNotificationBell();
    }
  }

  async function acceptBlueprintDiffProposal(proposal) {
    const courseCode = state.blueprint.courseCode || state.currentCourseCode;
    if (!courseCode || !proposal) return;
    setBpStatus("Building synchronized HTML + Markdown diff…");
    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/blueprint-review/propose-apply`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposal_id: proposal.id }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);

      const htmlEntry = data.html && data.html.available
        ? { ...data.html, modified: data.html.proposed }
        : null;
      const mdEntry = data.markdown && data.markdown.available
        ? { ...data.markdown, modified: data.markdown.proposed }
        : null;

      setBpStatus("");
      showUnifiedDiffModal({
        direction: "blueprint_apply",
        courseCode,
        blueprintProposalId: proposal.id,
        blueprintProposalTitle: proposal.title,
        activeTab: htmlEntry && htmlEntry.changed ? "html" : "markdown",
        html: htmlEntry,
        markdown: mdEntry,
        saving: false,
      });
    } catch (err) {
      setBpStatus(`Could not build diff: ${err.message}`, "error");
      showToast(`Could not prepare Blueprint diff (${err.message})`);
    }
  }

  async function recordBlueprintDecision(courseCode, proposalId, status, { silent = false } = {}) {
    if (!courseCode || !proposalId) return null;
    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/blueprint-review/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proposal_id: proposalId, status }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      if (data.scan && state.blueprint.courseCode === courseCode) {
        state.blueprint.scan = data.scan;
      }
      if (status === "queued") {
        await fetchCourseReviews(courseCode);
      }
      renderNotificationBell();
      if (state.blueprint.open) {
        renderBlueprintPage();
      }
      if (!silent) {
        if (status === "queued") {
          showToast("Accepted and added to Review queue");
        } else if (status === "rejected") {
          showToast("Proposal rejected (recoverable under Rejected)");
        } else if (status === "pending") {
          showToast("Proposal restored to Pending");
        }
      }
      return data;
    } catch (err) {
      if (!silent) showToast(`Could not update proposal (${err.message})`);
      return null;
    }
  }

  function renderBlueprintPage() {
    const courseCode = state.blueprint.courseCode || state.currentCourseCode;
    const scan = state.blueprint.courseCode === courseCode ? state.blueprint.scan : null;
    const proposals = scan && Array.isArray(scan.proposals) ? scan.proposals : [];
    const passed = scan && Array.isArray(scan.checks_passed) ? scan.checks_passed : [];

    // Update KPI summary counters across the whole course
    const totalPending = proposals.filter((p) => p.status === "pending").length;
    const totalAutoSync = proposals.filter((p) => p.status === "pending" && p.apply_mode === "diff").length;
    const totalAccepted = proposals.filter((p) => p.status === "accepted" || p.status === "queued").length;
    const totalRejected = proposals.filter((p) => p.status === "rejected").length;
    els.bpKpiPending.textContent = String(totalPending);
    els.bpKpiAutosync.textContent = String(totalAutoSync);
    els.bpKpiAccepted.textContent = String(totalAccepted);
    els.bpKpiRejected.textContent = String(totalRejected);

    if (!scan) {
      els.bpScanMeta.classList.add("hidden");
      els.bpPageFiltersCard.classList.add("hidden");
      els.bpFiltersBar.classList.add("hidden");
      els.bpProposalsList.innerHTML = "";
      els.bpPassedDetails.classList.add("hidden");
      els.bpMainHeading.textContent = "Proposed updates";
      els.bpEmptyState.classList.remove("hidden");
      els.bpEmptyState.textContent = state.blueprint.config && state.blueprint.config.doc_id
        ? "Click Run scan in the top bar to compare your live lessons against the linked Technical Architect Blueprint Google Doc and its nested lesson subtabs."
        : "Paste a Technical Architect Blueprint Google Doc URL on the left and click Run scan to inspect gaps.";
      return;
    }

    const scannedDate = scan.scanned_at ? new Date(scan.scanned_at).toLocaleString() : "";
    const subCount = Array.isArray(scan.subtabs_scanned) ? scan.subtabs_scanned.length : 0;
    els.bpScanMeta.classList.remove("hidden");
    els.bpScanMeta.textContent = `Scanned “${scan.tab_title || scan.tab_id}”${subCount > 0 ? ` + ${subCount} nested subtabs` : ""}${scannedDate ? ` · ${scannedDate}` : ""}`;

    // Build per-page filter list in left sidebar
    const pageGroups = new Map();
    proposals.forEach((p) => {
      const key = p.page_filename || "__course__";
      if (!pageGroups.has(key)) {
        pageGroups.set(key, { key, label: p.page_label || "Course-wide", pending: 0, total: 0 });
      }
      const g = pageGroups.get(key);
      g.total += 1;
      if (p.status === "pending") g.pending += 1;
    });

    if (state.blueprint.pageFilter !== "all" && !pageGroups.has(state.blueprint.pageFilter)) {
      state.blueprint.pageFilter = "all";
    }

    els.bpPageFiltersCard.classList.remove("hidden");
    els.bpPageFiltersList.innerHTML = "";
    const filterEntries = [
      { key: "all", label: "All pages", pending: totalPending, total: proposals.length },
      ...Array.from(pageGroups.values()),
    ];
    filterEntries.forEach((entry) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bp-page-filter-btn" + (state.blueprint.pageFilter === entry.key ? " is-active" : "");
      const lbl = document.createElement("span");
      lbl.textContent = entry.label;
      const cnt = document.createElement("span");
      cnt.className = "bp-page-filter-count";
      cnt.textContent = state.blueprint.statusFilter === "pending" ? String(entry.pending) : String(entry.total);
      btn.appendChild(lbl);
      btn.appendChild(cnt);
      btn.addEventListener("click", () => {
        state.blueprint.pageFilter = entry.key;
        renderBlueprintPage();
      });
      els.bpPageFiltersList.appendChild(btn);
    });

    const activePageEntry = filterEntries.find((e) => e.key === state.blueprint.pageFilter);
    els.bpMainHeading.textContent = activePageEntry && activePageEntry.key !== "all"
      ? activePageEntry.label
      : "All proposed updates";

    const scopedByPage = state.blueprint.pageFilter === "all"
      ? proposals
      : proposals.filter((p) => (p.page_filename || "__course__") === state.blueprint.pageFilter);

    const cPending = scopedByPage.filter((p) => p.status === "pending").length;
    const cAccepted = scopedByPage.filter((p) => p.status === "accepted" || p.status === "queued").length;
    const cRejected = scopedByPage.filter((p) => p.status === "rejected").length;
    const cAll = scopedByPage.length;

    els.bpFiltersBar.classList.remove("hidden");
    els.bpFilterPending.textContent = `Pending (${cPending})`;
    els.bpFilterAccepted.textContent = `Accepted (${cAccepted})`;
    els.bpFilterRejected.textContent = `Rejected (${cRejected})`;
    els.bpFilterAll.textContent = `All (${cAll})`;

    [
      [els.bpFilterPending, "pending"],
      [els.bpFilterAccepted, "accepted"],
      [els.bpFilterRejected, "rejected"],
      [els.bpFilterAll, "all"],
    ].forEach(([btn, key]) => {
      const active = state.blueprint.statusFilter === key;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    [
      [els.bpModeAll, "all"],
      [els.bpModeDiff, "diff"],
      [els.bpModeQueue, "queue"],
    ].forEach(([btn, key]) => {
      const active = state.blueprint.modeFilter === key;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", String(active));
    });

    const filtered = scopedByPage.filter((p) => {
      if (state.blueprint.statusFilter === "pending" && p.status !== "pending") return false;
      if (state.blueprint.statusFilter === "accepted" && !(p.status === "accepted" || p.status === "queued")) return false;
      if (state.blueprint.statusFilter === "rejected" && p.status !== "rejected") return false;
      if (state.blueprint.modeFilter === "diff" && p.apply_mode !== "diff") return false;
      if (state.blueprint.modeFilter === "queue" && p.apply_mode !== "queue") return false;
      return true;
    });

    els.bpProposalsList.innerHTML = "";
    if (filtered.length === 0) {
      els.bpEmptyState.classList.remove("hidden");
      els.bpEmptyState.textContent = state.blueprint.statusFilter === "pending"
        ? "No pending blueprint gaps match this filter."
        : "No proposals match this filter.";
    } else {
      els.bpEmptyState.classList.add("hidden");
      const catLabels = {
        cards: "Cards",
        table: "Table",
        content: "Content",
        references: "References",
        visual: "Visual",
        assessment: "Assessment",
        objectives: "Objectives",
        sme_review: "SME sign-off",
      };
      const sevLabels = { high: "High impact", medium: "Medium", info: "Optional" };

      filtered.forEach((p) => {
        const card = document.createElement("article");
        card.className = `bp-proposal-card sev-${p.severity || "info"} status-${p.status || "pending"}`;

        const top = document.createElement("div");
        top.className = "bp-proposal-top";
        const badges = document.createElement("div");
        badges.className = "bp-proposal-badges";

        const pagePill = document.createElement("span");
        pagePill.className = "bp-pill bp-pill--page";
        pagePill.textContent = p.page_label || "Course-wide";
        badges.appendChild(pagePill);

        const catPill = document.createElement("span");
        catPill.className = "bp-pill bp-pill--cat";
        catPill.textContent = catLabels[p.category] || p.category || "Gap";
        badges.appendChild(catPill);

        const sevPill = document.createElement("span");
        sevPill.className = `bp-pill bp-pill--sev-${p.severity || "info"}`;
        sevPill.textContent = sevLabels[p.severity] || "Review";
        badges.appendChild(sevPill);

        const modePill = document.createElement("span");
        modePill.className = p.apply_mode === "diff" ? "bp-pill bp-pill--mode-diff" : "bp-pill bp-pill--mode-queue";
        modePill.textContent = p.apply_mode === "diff" ? "Syncs HTML + Markdown + Google Doc" : "Sends to Review queue";
        badges.appendChild(modePill);

        top.appendChild(badges);

        if (p.status !== "pending") {
          const stPill = document.createElement("span");
          stPill.className = `bp-pill bp-pill--status-${p.status}`;
          stPill.textContent = p.status === "queued" ? "Queued for Jetski" : (p.status === "accepted" ? "Accepted & synced" : "Rejected");
          top.appendChild(stPill);
        }
        card.appendChild(top);

        const h3 = document.createElement("h3");
        h3.className = "bp-proposal-title";
        h3.textContent = p.title;
        card.appendChild(h3);

        const sum = document.createElement("p");
        sum.className = "bp-proposal-summary";
        sum.textContent = p.summary;
        card.appendChild(sum);

        if (p.blueprint_source) {
          const src = document.createElement("div");
          src.className = "bp-proposal-source";
          src.textContent = `Source: ${p.blueprint_source}`;
          card.appendChild(src);
        }

        if (Array.isArray(p.details) && p.details.length > 0) {
          const det = document.createElement("details");
          det.className = "bp-proposal-details";
          if (p.severity === "high" && p.status === "pending" && p.details.length <= 6) {
            det.open = true;
          }
          const summ = document.createElement("summary");
          summ.textContent = `Inspect details (${p.details.length})`;
          det.appendChild(summ);
          const ul = document.createElement("ul");
          p.details.forEach((line) => {
            const li = document.createElement("li");
            li.textContent = line;
            ul.appendChild(li);
          });
          det.appendChild(ul);
          card.appendChild(det);
        }

        const footer = document.createElement("div");
        footer.className = "bp-proposal-footer";

        const leftMeta = document.createElement("div");
        if (p.page_filename) {
          const gotoBtn = document.createElement("button");
          gotoBtn.type = "button";
          gotoBtn.className = "bp-goto-link";
          gotoBtn.textContent = `Open ${p.page_label || p.page_filename} →`;
          gotoBtn.addEventListener("click", () => {
            leaveBlueprintPage();
            selectPage(courseCode, p.page_filename, { pushHash: true });
          });
          leftMeta.appendChild(gotoBtn);
        }
        footer.appendChild(leftMeta);

        const actions = document.createElement("div");
        actions.className = "bp-proposal-actions";
        if (p.status === "pending") {
          const rejBtn = document.createElement("button");
          rejBtn.type = "button";
          rejBtn.className = "btn btn-outlined btn-xs notif-btn-danger";
          rejBtn.textContent = "Reject";
          rejBtn.addEventListener("click", () => {
            recordBlueprintDecision(courseCode, p.id, "rejected");
          });
          actions.appendChild(rejBtn);

          const accBtn = document.createElement("button");
          accBtn.type = "button";
          accBtn.className = p.apply_mode === "diff" ? "btn btn-filled btn-xs" : "btn btn-tonal btn-xs";
          accBtn.textContent = p.apply_mode === "diff" ? "Accept & review diff" : "Accept → Review queue";
          accBtn.addEventListener("click", () => {
            if (p.apply_mode === "diff") {
              acceptBlueprintDiffProposal(p);
            } else {
              recordBlueprintDecision(courseCode, p.id, "queued");
            }
          });
          actions.appendChild(accBtn);
        } else {
          const restoreBtn = document.createElement("button");
          restoreBtn.type = "button";
          restoreBtn.className = "btn btn-outlined btn-xs";
          restoreBtn.textContent = "Restore to pending";
          restoreBtn.addEventListener("click", () => {
            recordBlueprintDecision(courseCode, p.id, "pending");
          });
          actions.appendChild(restoreBtn);
        }
        footer.appendChild(actions);
        card.appendChild(footer);
        els.bpProposalsList.appendChild(card);
      });
    }

    if (passed.length > 0) {
      els.bpPassedDetails.classList.remove("hidden");
      els.bpPassedCount.textContent = String(passed.length);
      els.bpPassedList.innerHTML = "";
      passed.forEach((txt) => {
        const li = document.createElement("li");
        li.textContent = txt;
        els.bpPassedList.appendChild(li);
      });
    } else {
      els.bpPassedDetails.classList.add("hidden");
    }
  }

  async function loadMarkdownFile(course, mdFilename, { scrollTop = true } = {}) {
    const seq = ++state.markdownFetchSeq;
    const currentPage = course.pages.find((p) => p.filename === state.currentFilename);
    const matchedMd = (currentPage && currentPage.markdown_file) || "";

    state.mdSyncState = null;

    if (!mdFilename) {
      state.currentMarkdownFile = "";
      state.markdownData = null;
      els.markdownRendered.classList.add("hidden");
      els.markdownEmpty.textContent =
        "No Markdown file matched this page automatically. Pick a document from the dropdown above.";
      els.markdownEmpty.classList.remove("hidden");
      els.markdownMetaText.textContent = course.markdown_dir_name || "";
      els.markdownMatchBtn.classList.add("hidden");
      renderMdSyncUi();
      return;
    }

    state.currentMarkdownFile = mdFilename;
    if (els.markdownFileSelect.value !== mdFilename) {
      els.markdownFileSelect.value = mdFilename;
    }

    const isMatched = Boolean(matchedMd && matchedMd === mdFilename);
    els.markdownMatchBtn.classList.toggle("hidden", !matchedMd || isMatched);

    try {
      const url = `/api/courses/${encodeURIComponent(course.code)}/markdown?file=${encodeURIComponent(mdFilename)}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (seq !== state.markdownFetchSeq) return;

      applyMarkdownPayload(data, { isMatched, scrollTop });
    } catch (err) {
      if (seq !== state.markdownFetchSeq) return;
      state.markdownData = null;
      els.markdownRendered.classList.add("hidden");
      els.markdownEmpty.textContent = `Could not load ${mdFilename} (${err.message}).`;
      els.markdownEmpty.classList.remove("hidden");
      els.markdownMetaText.textContent = mdFilename;
      renderMdSyncUi();
    }
  }

  async function loadHtmlSource(courseCode, filename, { forceReload = false } = {}) {
    const seq = ++state.htmlFetchSeq;
    const alreadyLoaded =
      !forceReload &&
      state.htmlData &&
      state.htmlData.course_code === courseCode &&
      state.htmlData.filename === filename;

    if (alreadyLoaded) {
      els.htmlEditorFilename.textContent = filename;
      if (els.htmlEditor.value !== state.htmlDraft) {
        els.htmlEditor.value = state.htmlDraft;
      }
      updateHtmlMetaBar(state.htmlData);
      updateHtmlDirtyUi();
      refreshFindMatches("html", { jump: false });
      return true;
    }

    els.htmlEditorFilename.textContent = filename;
    els.htmlMetaText.textContent = "Loading HTML source...";
    els.htmlEditor.readOnly = true;

    try {
      const url = `/api/courses/${encodeURIComponent(courseCode)}/html?file=${encodeURIComponent(filename)}`;
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (seq !== state.htmlFetchSeq) return false;

      state.htmlData = data;
      state.htmlDraft = data.content || "";
      els.htmlEditor.value = state.htmlDraft;
      els.htmlEditor.readOnly = false;
      updateHtmlMetaBar(data);
      updateHtmlDirtyUi();
      refreshFindMatches("html", { jump: false });
      return true;
    } catch (err) {
      if (seq !== state.htmlFetchSeq) return false;
      els.htmlEditor.readOnly = false;
      els.htmlMetaText.textContent = `Could not load ${filename} (${err.message})`;
      showToast(`Could not load HTML source (${err.message})`);
      return false;
    }
  }

  function updateHtmlMetaBar(data) {
    if (!data) {
      els.htmlMetaText.textContent = "";
      return;
    }
    const parts = [data.label || data.filename];
    if (typeof data.line_count === "number") parts.push(`${data.line_count} lines`);
    const rel = formatRelativeTime(data.last_modified);
    if (rel) parts.push(rel);
    if (data.git_status === "modified" || data.git_status === "added") {
      parts.push("Edited locally");
    }
    els.htmlMetaText.textContent = parts.join(" · ");
  }

  async function setHtmlEditOpen(wantOpen, { announce = false } = {}) {
    const next = Boolean(wantOpen);
    if (next && state.quickEditOpen) {
      if (!confirmDiscardUnsaved({ checkHtml: false, checkInline: true, checkSwap: false, actionLabel: "open the HTML source editor" })) {
        return;
      }
      revertInlineEdits({ confirm: false, silent: true });
      setQuickEditOpen(false, { announce: false });
    }
    if (next && (state.swapDrawerOpen || hasActiveSwapPreview())) {
      if (!confirmDiscardUnsaved({ checkHtml: false, checkInline: false, checkSwap: true, actionLabel: "open the HTML source editor" })) {
        return;
      }
      clearSwapSession({ restoreDom: true });
      setSwapDrawerOpen(false, { announce: false });
    }
    if (next && state.reviewPickMode) {
      setReviewPickMode(false, { announce: false });
    }
    state.htmlEditOpen = next;
    els.editHtmlBtn.classList.toggle("is-active", next);
    els.editHtmlBtn.setAttribute("aria-pressed", String(next));
    els.previewFrameShell.classList.toggle("hidden", next);
    els.htmlEditorPane.classList.toggle("hidden", !next);

    if (next && state.currentCourseCode && state.currentFilename) {
      await loadHtmlSource(state.currentCourseCode, state.currentFilename, { forceReload: false });
      els.htmlEditor.focus();
    }

    updateHtmlDirtyUi();
    if (announce) {
      showToast(next ? "HTML editor open" : "Live HTML preview");
    }
  }

  // =========================================================================
  // QUICK EDIT & PICK-ON-PAGE OVERLAY BRIDGE (SAME-ORIGIN IFRAME)
  // =========================================================================
  function getCleanVisibleText(el) {
    if (!el) return "";
    const clone = el.cloneNode(true);
    clone
      .querySelectorAll(".glossary-card, .cite-popover, svg, script, style, .sr-only")
      .forEach((node) => node.remove());
    return (clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function getSectionHeadingForEl(el) {
    if (!el) return "";
    const sec = el.closest("section, article, .scenario-hook-card, .diagram-container, .protip-card, .faq-card");
    if (sec) {
      const h = sec.querySelector("h1, h2, h3, .scenario-hook-headline, .collapsible-card-title");
      if (h) return getCleanVisibleText(h).slice(0, 90);
    }
    let cur = el;
    while (cur && cur !== cur.ownerDocument.body) {
      let sib = cur.previousElementSibling;
      while (sib) {
        if (/^H[1-4]$/.test(sib.tagName)) {
          return getCleanVisibleText(sib).slice(0, 90);
        }
        const innerH = sib.querySelector && sib.querySelector("h1, h2, h3");
        if (innerH) return getCleanVisibleText(innerH).slice(0, 90);
        sib = sib.previousElementSibling;
      }
      cur = cur.parentElement;
    }
    return "";
  }

  const quickEditSession = {
    doc: null,
    activeEl: null,
    preFocusHtml: "",
    linkPopoverOpen: false,
    savedRange: null,
    savedAnchor: null,
    savedInitialText: "",
  };

  function normalizeSemanticTagsInEl(rootEl) {
    if (!rootEl) return;
    const ownerDoc = rootEl.ownerDocument || document;
    rootEl.querySelectorAll("b, i").forEach((node) => {
      const replacement = ownerDoc.createElement(node.tagName === "B" ? "strong" : "em");
      while (node.firstChild) replacement.appendChild(node.firstChild);
      node.replaceWith(replacement);
    });
    rootEl.querySelectorAll("span").forEach((span) => {
      const hasSemantic = Array.from(span.attributes).some(
        (attr) =>
          attr.name !== "style" &&
          attr.name !== "contenteditable" &&
          !attr.name.startsWith("data-crh-")
      );
      if (hasSemantic) return;
      const styleText = (span.getAttribute("style") || "").toLowerCase();
      if (/font-weight\s*:\s*(?:bold|[6-9]00)\b/.test(styleText)) {
        const strong = ownerDoc.createElement("strong");
        while (span.firstChild) strong.appendChild(span.firstChild);
        span.replaceWith(strong);
      } else {
        const frag = ownerDoc.createDocumentFragment();
        while (span.firstChild) frag.appendChild(span.firstChild);
        span.replaceWith(frag);
      }
    });
  }

  function serializeQuickEditHtml(el) {
    if (!el) return "";
    const clone = el.cloneNode(true);
    normalizeSemanticTagsInEl(clone);
    clone.querySelectorAll("*").forEach((node) => {
      node.removeAttribute("contenteditable");
      node.removeAttribute("spellcheck");
      Array.from(node.attributes).forEach((attr) => {
        if (attr.name.startsWith("data-crh-")) node.removeAttribute(attr.name);
      });
      if (node.tagName === "STRONG" || node.tagName === "EM" || node.tagName === "A") {
        node.removeAttribute("style");
      }
      if (node.tagName === "A") {
        const href = (node.getAttribute("href") || "").trim();
        if (/^https?:\/\//i.test(href)) {
          node.setAttribute("target", "_blank");
          node.setAttribute("rel", "noopener noreferrer");
        } else {
          node.removeAttribute("target");
          node.removeAttribute("rel");
        }
      }
    });
    const walker = (clone.ownerDocument || document).createTreeWalker(clone, NodeFilter.SHOW_TEXT);
    let txtNode;
    while ((txtNode = walker.nextNode())) {
      if (txtNode.parentElement && txtNode.parentElement.closest("code, kbd")) continue;
      if (txtNode.nodeValue && txtNode.nodeValue.includes("\u00a0")) {
        txtNode.nodeValue = txtNode.nodeValue.replace(/\u00a0/g, " ");
      }
    }
    return clone.innerHTML.trim();
  }

  function normalizeQuickEditHtmlForCompare(htmlStr) {
    return String(htmlStr || "")
      .replace(/\u00a0|&nbsp;/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function getQuickEditFormattingSignature(el) {
    if (!el) return "";
    const parts = [];
    el.querySelectorAll("strong, b, em, i, a").forEach((node) => {
      if (node.closest(".glossary-card, .cite-popover, sup")) return;
      const tag = node.tagName === "B" ? "strong" : node.tagName === "I" ? "em" : node.tagName.toLowerCase();
      const href = tag === "a" ? (node.getAttribute("href") || "").trim() : "";
      const txt = getCleanVisibleText(node);
      parts.push(`${tag}|${href}|${txt}`);
    });
    return parts.join("\n");
  }

  function getSelectionAnchorInEditable(doc, activeEl) {
    if (!doc || !activeEl) return null;
    const sel = doc.getSelection ? doc.getSelection() : null;
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!activeEl.contains(range.commonAncestorContainer)) return null;
    const checkNode = (node) => {
      const elem = node && node.nodeType === 1 ? node : node && node.parentElement ? node.parentElement : null;
      if (!elem || !activeEl.contains(elem)) return null;
      const a = elem.closest("a");
      if (!a || !activeEl.contains(a) || a.closest("sup, .glossary-card, .cite-popover")) return null;
      return a;
    };
    const fromCommon = checkNode(range.commonAncestorContainer);
    if (fromCommon) return fromCommon;
    const fromStart = checkNode(range.startContainer);
    if (fromStart) return fromStart;
    return checkNode(range.endContainer);
  }

  function isSelectionBoldInEditable(doc, activeEl) {
    if (!doc || !activeEl) return false;
    const sel = doc.getSelection ? doc.getSelection() : null;
    if (!sel || sel.rangeCount === 0) return false;
    const range = sel.getRangeAt(0);
    if (!activeEl.contains(range.commonAncestorContainer)) return false;
    try {
      if (typeof doc.queryCommandState === "function" && doc.queryCommandState("bold")) {
        return true;
      }
    } catch (_) {}
    const node = range.commonAncestorContainer;
    const elem = node && node.nodeType === 1 ? node : node && node.parentElement ? node.parentElement : null;
    if (!elem || !activeEl.contains(elem)) return false;
    const strong = elem.closest("strong, b");
    return Boolean(strong && activeEl.contains(strong));
  }

  function updateQuickEditFormatToolbar() {
    if (!els.quickEditBoldBtn || !els.quickEditLinkBtn) return;
    const doc = quickEditSession.doc;
    const activeEl = quickEditSession.activeEl;
    const hasActive = Boolean(state.quickEditOpen && doc && activeEl && activeEl.isConnected);
    els.quickEditBoldBtn.disabled = !hasActive;
    els.quickEditLinkBtn.disabled = !hasActive;

    if (!hasActive) {
      els.quickEditBoldBtn.classList.remove("is-active");
      els.quickEditBoldBtn.setAttribute("aria-pressed", "false");
      els.quickEditLinkBtn.classList.remove("is-active");
      els.quickEditLinkBtn.setAttribute("aria-pressed", "false");
      if (els.quickEditLinkBtnLabel) els.quickEditLinkBtnLabel.textContent = "Link";
      return;
    }

    const boldOn = isSelectionBoldInEditable(doc, activeEl);
    els.quickEditBoldBtn.classList.toggle("is-active", boldOn);
    els.quickEditBoldBtn.setAttribute("aria-pressed", String(boldOn));

    const anchor = quickEditSession.linkPopoverOpen
      ? quickEditSession.savedAnchor
      : getSelectionAnchorInEditable(doc, activeEl);
    const linkOn = Boolean(anchor || quickEditSession.linkPopoverOpen);
    els.quickEditLinkBtn.classList.toggle("is-active", linkOn);
    els.quickEditLinkBtn.setAttribute("aria-pressed", String(linkOn));
    if (els.quickEditLinkBtnLabel) {
      els.quickEditLinkBtnLabel.textContent = anchor ? "Edit link" : "Link";
    }
  }

  function syncEditableElState(el) {
    if (!el || !el.isConnected) return;
    const key = el.dataset.crhBlockKey || "";
    const origText = el.dataset.crhOrigText || "";
    const origHtml = el.dataset.crhOrigHtml || "";
    const origNormHtml = el.dataset.crhOrigNormHtml || normalizeQuickEditHtmlForCompare(origHtml);
    const origFmt = el.dataset.crhOrigFmt || "";
    const newText = getCleanVisibleText(el);
    const newHtml = serializeQuickEditHtml(el);
    const newNormHtml = normalizeQuickEditHtmlForCompare(newHtml);
    const curFmt = getQuickEditFormattingSignature(el);
    const formattingChanged =
      newNormHtml !== origNormHtml &&
      (el.dataset.crhFmtDirty === "1" || curFmt !== origFmt || newText === origText);

    if (!origText || (newText === origText && newNormHtml === origNormHtml)) {
      if (state.inlineEdits.has(key)) {
        state.inlineEdits.delete(key);
      }
      delete el.dataset.crhEdited;
      delete el.dataset.crhFmtDirty;
    } else {
      state.inlineEdits.set(key, {
        id: key,
        el,
        oldText: origText,
        newText,
        originalHtml: origHtml,
        newHtml,
        formattingChanged,
        sectionHeading: getSectionHeadingForEl(el),
        tagName: el.tagName.toLowerCase(),
      });
      el.dataset.crhEdited = "1";
    }
    updateQuickEditUi();
  }

  function commitEditableEl(el) {
    if (!el || el.getAttribute("contenteditable") !== "true") return;
    normalizeSemanticTagsInEl(el);
    el.removeAttribute("contenteditable");
    syncEditableElState(el);
    if (quickEditSession.activeEl === el) {
      quickEditSession.activeEl = null;
    }
    updateQuickEditFormatToolbar();
  }

  function normalizeQuickEditUrl(rawUrl) {
    const trimmed = String(rawUrl || "").trim();
    if (!trimmed) {
      return { ok: false, url: "", error: "Enter a URL to apply this hyperlink." };
    }
    if (/^(?:javascript|data|vbscript):/i.test(trimmed)) {
      return { ok: false, url: "", error: "That URL scheme is not allowed. Use https://, http://, /, #, or mailto:." };
    }
    let normalized = trimmed;
    if (!/^(?:https?:\/\/|\/|#|mailto:)/i.test(normalized)) {
      if (/^[a-z0-9.-]+\.[a-z]{2,}(?:[/:?#].*)?$/i.test(normalized)) {
        normalized = `https://${normalized}`;
      } else {
        return { ok: false, url: "", error: "Enter a valid https://, http://, /, #, or mailto: URL." };
      }
    }
    return { ok: true, url: normalized, error: "" };
  }

  function closeQuickEditLinkPopover({ restoreFocus = true } = {}) {
    if (!els.quickEditLinkPopover) return;
    els.quickEditLinkPopover.classList.add("hidden");
    if (els.quickEditLinkError) {
      els.quickEditLinkError.textContent = "";
      els.quickEditLinkError.classList.add("hidden");
    }
    quickEditSession.linkPopoverOpen = false;
    const doc = quickEditSession.doc;
    const activeEl = quickEditSession.activeEl;
    const savedRange = quickEditSession.savedRange;
    quickEditSession.savedRange = null;
    quickEditSession.savedAnchor = null;
    quickEditSession.savedInitialText = "";

    if (restoreFocus && doc && activeEl && activeEl.isConnected) {
      activeEl.focus();
      if (savedRange) {
        try {
          const sel = doc.getSelection ? doc.getSelection() : null;
          if (sel) {
            sel.removeAllRanges();
            sel.addRange(savedRange);
          }
        } catch (_) {}
      }
    }
    updateQuickEditFormatToolbar();
  }

  function openQuickEditLinkPopover() {
    const doc = quickEditSession.doc;
    const activeEl = quickEditSession.activeEl;
    if (!state.quickEditOpen || !doc || !activeEl || !activeEl.isConnected || !els.quickEditLinkPopover) {
      return;
    }
    const sel = doc.getSelection ? doc.getSelection() : null;
    let range = null;
    if (sel && sel.rangeCount > 0) {
      const candidate = sel.getRangeAt(0);
      if (activeEl.contains(candidate.commonAncestorContainer)) {
        range = candidate.cloneRange();
      }
    }
    const anchor = getSelectionAnchorInEditable(doc, activeEl);
    const initialText = anchor ? (anchor.textContent || "") : range ? range.toString() : "";
    const initialUrl = anchor ? anchor.getAttribute("href") || "" : "";

    quickEditSession.linkPopoverOpen = true;
    quickEditSession.savedRange = range;
    quickEditSession.savedAnchor = anchor;
    quickEditSession.savedInitialText = initialText;

    if (els.quickEditLinkText) els.quickEditLinkText.value = initialText;
    if (els.quickEditLinkUrl) els.quickEditLinkUrl.value = initialUrl;
    if (els.quickEditLinkApply) {
      els.quickEditLinkApply.textContent = anchor ? "Update link" : "Apply link";
    }
    if (els.quickEditLinkRemove) {
      els.quickEditLinkRemove.classList.toggle("hidden", !anchor);
    }
    if (els.quickEditLinkError) {
      els.quickEditLinkError.textContent = "";
      els.quickEditLinkError.classList.add("hidden");
    }
    els.quickEditLinkPopover.classList.remove("hidden");
    updateQuickEditFormatToolbar();

    if (!initialText.trim() && els.quickEditLinkText) {
      els.quickEditLinkText.focus();
    } else if (els.quickEditLinkUrl) {
      els.quickEditLinkUrl.focus();
      els.quickEditLinkUrl.select();
    }
  }

  function setQuickEditLinkAttrs(anchorEl, url) {
    anchorEl.setAttribute("href", url);
    if (/^https?:\/\//i.test(url)) {
      anchorEl.setAttribute("target", "_blank");
      anchorEl.setAttribute("rel", "noopener noreferrer");
    } else {
      anchorEl.removeAttribute("target");
      anchorEl.removeAttribute("rel");
    }
  }

  function applyQuickEditLinkFromPopover(e) {
    if (e) e.preventDefault();
    const doc = quickEditSession.doc;
    const activeEl = quickEditSession.activeEl;
    if (!doc || !activeEl || !activeEl.isConnected) {
      closeQuickEditLinkPopover({ restoreFocus: false });
      return;
    }
    const parsed = normalizeQuickEditUrl(els.quickEditLinkUrl ? els.quickEditLinkUrl.value : "");
    if (!parsed.ok) {
      if (els.quickEditLinkError) {
        els.quickEditLinkError.textContent = parsed.error;
        els.quickEditLinkError.classList.remove("hidden");
      }
      if (els.quickEditLinkUrl) els.quickEditLinkUrl.focus();
      return;
    }

    const desiredText = els.quickEditLinkText ? els.quickEditLinkText.value : "";
    const textModified = desiredText !== quickEditSession.savedInitialText;
    let targetAnchor = quickEditSession.savedAnchor;

    if (targetAnchor && targetAnchor.isConnected && activeEl.contains(targetAnchor)) {
      setQuickEditLinkAttrs(targetAnchor, parsed.url);
      if (textModified && desiredText.trim()) {
        targetAnchor.textContent = desiredText;
      }
    } else {
      const a = doc.createElement("a");
      setQuickEditLinkAttrs(a, parsed.url);
      const range = quickEditSession.savedRange;
      if (range && activeEl.contains(range.commonAncestorContainer)) {
        if (!range.collapsed) {
          if (textModified && desiredText.trim()) {
            range.deleteContents();
            a.textContent = desiredText;
          } else {
            const frag = range.extractContents();
            // Avoid illegal nested <a> inside <a>
            frag.querySelectorAll("a").forEach((nestedA) => {
              const innerFrag = doc.createDocumentFragment();
              while (nestedA.firstChild) innerFrag.appendChild(nestedA.firstChild);
              nestedA.replaceWith(innerFrag);
            });
            a.appendChild(frag);
          }
          range.insertNode(a);
        } else {
          a.textContent = desiredText.trim() || parsed.url;
          range.insertNode(a);
        }
      } else {
        a.textContent = desiredText.trim() || parsed.url;
        activeEl.appendChild(doc.createTextNode(" "));
        activeEl.appendChild(a);
      }
      targetAnchor = a;
    }

    activeEl.dataset.crhFmtDirty = "1";
    closeQuickEditLinkPopover({ restoreFocus: false });
    activeEl.focus();
    try {
      const sel = doc.getSelection ? doc.getSelection() : null;
      if (sel && targetAnchor && targetAnchor.isConnected) {
        const afterRange = doc.createRange();
        afterRange.setStartAfter(targetAnchor);
        afterRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(afterRange);
      }
    } catch (_) {}
    syncEditableElState(activeEl);
    updateQuickEditFormatToolbar();
  }

  function removeQuickEditLinkFromPopover() {
    const doc = quickEditSession.doc;
    const activeEl = quickEditSession.activeEl;
    const anchor = quickEditSession.savedAnchor;
    if (!doc || !activeEl || !anchor || !anchor.isConnected || !activeEl.contains(anchor)) {
      closeQuickEditLinkPopover({ restoreFocus: true });
      return;
    }
    const parent = anchor.parentNode;
    const lastMoved = anchor.lastChild;
    while (anchor.firstChild) {
      parent.insertBefore(anchor.firstChild, anchor);
    }
    anchor.remove();
    activeEl.dataset.crhFmtDirty = "1";
    closeQuickEditLinkPopover({ restoreFocus: false });
    activeEl.focus();
    try {
      const sel = doc.getSelection ? doc.getSelection() : null;
      if (sel && lastMoved && lastMoved.isConnected) {
        const afterRange = doc.createRange();
        afterRange.setStartAfter(lastMoved);
        afterRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(afterRange);
      }
    } catch (_) {}
    syncEditableElState(activeEl);
    updateQuickEditFormatToolbar();
  }

  function toggleQuickEditBold() {
    const doc = quickEditSession.doc;
    const activeEl = quickEditSession.activeEl;
    if (!state.quickEditOpen || !doc || !activeEl || !activeEl.isConnected) return;
    if (quickEditSession.linkPopoverOpen) {
      closeQuickEditLinkPopover({ restoreFocus: true });
    }
    activeEl.focus();
    try {
      doc.execCommand("styleWithCSS", false, false);
    } catch (_) {}
    try {
      doc.execCommand("bold", false, null);
    } catch (_) {}
    activeEl.dataset.crhFmtDirty = "1";
    syncEditableElState(activeEl);
    updateQuickEditFormatToolbar();
  }

  function updateQuickEditUi() {
    const count = state.inlineEdits.size;
    els.quickEditBtn.classList.toggle("is-active", state.quickEditOpen);
    els.quickEditBtn.setAttribute("aria-pressed", String(state.quickEditOpen));
    els.quickEditDirtyDot.classList.toggle("hidden", count === 0);
    els.quickEditBar.classList.toggle("hidden", !state.quickEditOpen && count === 0);
    els.quickEditCountPill.classList.toggle("hidden", count === 0);
    els.quickEditCountPill.textContent = `${count} edit${count === 1 ? "" : "s"}`;
    els.quickEditRevertBtn.disabled = count === 0;
    els.quickEditSaveBtn.disabled = count === 0;
    updateQuickEditFormatToolbar();
    syncTopbarMenusUi();
  }

  function syncIframeOverlayClasses() {
    try {
      const doc = els.pageFrame.contentDocument;
      if (!doc || !doc.body) return;
      doc.body.classList.toggle("crh-quick-edit", state.quickEditOpen);
      doc.body.classList.toggle("crh-pick-review", state.reviewPickMode);
      doc.body.classList.toggle("crh-swap-mode", state.swapPickMode);
    } catch (_) {}
  }

  function setQuickEditOpen(wantOpen, { announce = false } = {}) {
    const next = Boolean(wantOpen);
    if (!next) {
      closeQuickEditLinkPopover({ restoreFocus: false });
      if (quickEditSession.activeEl) {
        commitEditableEl(quickEditSession.activeEl);
      }
    }
    if (next && state.htmlEditOpen) {
      setHtmlEditOpen(false, { announce: false });
    }
    if (next && (state.swapDrawerOpen || hasActiveSwapPreview())) {
      if (!confirmDiscardUnsaved({ checkHtml: false, checkInline: false, checkSwap: true, actionLabel: "open Quick Edit" })) {
        return;
      }
      clearSwapSession({ restoreDom: true });
      setSwapDrawerOpen(false, { announce: false });
    }
    if (next && state.reviewPickMode) {
      setReviewPickMode(false, { announce: false });
    }
    state.quickEditOpen = next;
    installIframeOverlayBridge();
    syncIframeOverlayClasses();
    updateQuickEditUi();
    if (announce) {
      showToast(next ? "Quick edit on: click any text on the page to edit" : "Quick edit off");
    }
  }

  function revertInlineEdits({ confirm = true, silent = false } = {}) {
    if (state.inlineEdits.size === 0) return;
    if (confirm && !window.confirm(`Revert all ${state.inlineEdits.size} Quick Edit change${state.inlineEdits.size === 1 ? "" : "s"} on this page?`)) {
      return;
    }
    closeQuickEditLinkPopover({ restoreFocus: false });
    state.inlineEdits.forEach((entry) => {
      if (entry.el && entry.el.isConnected) {
        entry.el.innerHTML = entry.originalHtml;
        delete entry.el.dataset.crhEdited;
        delete entry.el.dataset.crhOrigText;
        delete entry.el.dataset.crhOrigHtml;
        delete entry.el.dataset.crhOrigNormHtml;
        delete entry.el.dataset.crhOrigFmt;
        delete entry.el.dataset.crhFmtDirty;
        entry.el.removeAttribute("contenteditable");
      }
    });
    quickEditSession.activeEl = null;
    state.inlineEdits.clear();
    updateQuickEditUi();
    if (!silent) showToast("Reverted Quick Edit changes");
  }

  function setReviewPickMode(wantOn, { announce = false } = {}) {
    const next = Boolean(wantOn);
    if (next && state.htmlEditOpen) {
      setHtmlEditOpen(false, { announce: false });
    }
    if (next && state.quickEditOpen) {
      setQuickEditOpen(false, { announce: false });
    }
    if (next && !state.reviewDrawerOpen) {
      setReviewDrawerOpen(true, { announce: false });
    }
    state.reviewPickMode = next;
    els.reviewPickBtn.classList.toggle("is-active", next);
    els.reviewPickBtn.setAttribute("aria-pressed", String(next));
    els.reviewPickBtn.textContent = next ? "Picking..." : "Pick on page";
    els.pickReviewBar.classList.toggle("hidden", !next);
    installIframeOverlayBridge();
    syncIframeOverlayClasses();
    if (announce) {
      showToast(next ? "Highlight text or click a section on the page" : "Exited pick mode");
    }
  }

  function installIframeOverlayBridge() {
    let doc;
    try {
      doc = els.pageFrame.contentDocument;
    } catch (_) {
      return;
    }
    if (!doc || !doc.body || !doc.head) return;

    if (!doc.getElementById("crh-overlay-style")) {
      const style = doc.createElement("style");
      style.id = "crh-overlay-style";
      style.textContent = `
        body.crh-quick-edit [data-crh-editable="1"] {
          transition: outline-color 0.14s ease, background-color 0.14s ease;
          border-radius: 6px;
        }
        body.crh-quick-edit [data-crh-editable="1"]:hover {
          outline: 2px dashed #3186ff;
          outline-offset: 3px;
          cursor: text;
        }
        body.crh-quick-edit [data-crh-editable="1"][contenteditable="true"] {
          outline: 2px solid #2051da !important;
          outline-offset: 3px;
          background-color: rgba(49, 134, 255, 0.08) !important;
        }
        body [data-crh-edited="1"] {
          box-shadow: inset 3px 0 0 #2051da, 0 0 0 1px rgba(49, 134, 255, 0.35);
          background-color: rgba(49, 134, 255, 0.06);
          border-radius: 6px;
        }
        body.crh-pick-review [data-crh-pickable="1"]:hover {
          outline: 2px solid #3186ff;
          outline-offset: 3px;
          border-radius: 8px;
          cursor: crosshair;
        }
        body.crh-swap-mode [data-crh-swappable="1"] {
          transition: outline-color 0.14s ease, box-shadow 0.14s ease;
        }
        body.crh-swap-mode [data-crh-swappable="1"]:hover {
          outline: 2px dashed #3186ff;
          outline-offset: 4px;
          border-radius: 10px;
          cursor: pointer;
        }
        body [data-crh-swap-selected="1"] {
          outline: 2.5px solid #2051da !important;
          outline-offset: 4px;
          border-radius: 10px;
          box-shadow: 0 0 0 5px rgba(49, 134, 255, 0.14);
        }
      `;
      doc.head.appendChild(style);
    }

    quickEditSession.doc = doc;
    if (doc.documentElement.dataset.crhBridgeBound === "1") {
      syncIframeOverlayClasses();
      return;
    }
    doc.documentElement.dataset.crhBridgeBound = "1";
    quickEditSession.activeEl = null;
    closeQuickEditLinkPopover({ restoreFocus: false });

    const root = doc.querySelector("main") || doc.body;
    const excludedClosest =
      "header.site-header, nav, footer, .left-sidebar, .review-header-toolbar, .review-margin-card, #reviewSelectionPopover, button, summary, svg, pre, script, style, .glossary-card, .cite-popover, [aria-hidden='true']";
    const blockChildrenSel = "p, div, ul, ol, table, section, h1, h2, h3, h4, figure, pre, blockquote";

    let blockSeq = 0;
    root.querySelectorAll("h1, h2, h3, h4, p, li, td, th, figcaption, blockquote").forEach((el) => {
      if (el.closest(excludedClosest)) return;
      if (el.querySelector(blockChildrenSel)) return;
      if (!getCleanVisibleText(el)) return;
      blockSeq += 1;
      el.dataset.crhEditable = "1";
      el.dataset.crhBlockKey = `blk-${blockSeq}`;
      el.querySelectorAll(".glossary-card, .cite-popover").forEach((tip) => {
        tip.setAttribute("contenteditable", "false");
      });
    });

    root
      .querySelectorAll(
        "section, .scenario-hook-card, .diagram-container, .admonition, .protip-card, .faq-card, .topic-breakdown-item, .product-comparison-board, figure, table, [data-crh-editable='1']"
      )
      .forEach((el) => {
        if (el.closest(excludedClosest)) return;
        el.dataset.crhPickable = "1";
      });

    const swappableSel = [
      ".product-comparison-board",
      ".comparison-table-wrapper",
      ".topic-breakdown-list",
      ".progressive-steps-card",
      ".lesson-tabs-card",
      ".gdoc-ref-stack",
      ".checklist-card-stack",
      ".faq-card",
      ".admonition",
      ".protip-card",
      ".scenario-hook-card",
      ".diagram-container",
      ".process-walkthrough-card",
      ".state-machine-card",
      ".kc-choice-card",
      ".kc-classify-card",
      ".kc-order-card",
      "table",
      "ul",
      "ol",
    ].join(", ");
    root.querySelectorAll(swappableSel).forEach((el) => {
      if (el.closest(excludedClosest)) return;
      if (el.closest(".objectives-section, .summary-pills-grid, .references-section, .toc-list")) return;
      if (el.parentElement && el.parentElement.closest("[data-crh-swappable='1']")) return;
      if (!getCleanVisibleText(el)) return;
      el.dataset.crhSwappable = "1";
    });

    doc.addEventListener(
      "click",
      (e) => {
        if (state.swapPickMode) {
          const target =
            e.target && e.target.closest
              ? e.target.closest("[data-crh-swappable='1'], [data-crh-swap-selected='1']")
              : null;
          if (!target) return;
          e.preventDefault();
          e.stopPropagation();
          selectSwapBlock(target);
          return;
        }

        // Keep live-swapped tabs & progressive steppers interactive right inside preview
        const swappedWrap =
          e.target && e.target.closest ? e.target.closest("[data-crh-swapped-preview='1']") : null;
        if (swappedWrap && !state.quickEditOpen && !state.reviewPickMode) {
          const tabBtn = e.target.closest(".lesson-tab-btn");
          if (tabBtn) {
            e.preventDefault();
            const card = tabBtn.closest(".lesson-tabs-card");
            if (card) {
              const targetId = tabBtn.getAttribute("aria-controls");
              card.querySelectorAll(".lesson-tab-btn").forEach((b) => {
                const active = b === tabBtn;
                b.setAttribute("aria-selected", String(active));
                if (active) b.removeAttribute("tabindex");
                else b.setAttribute("tabindex", "-1");
              });
              card.querySelectorAll(".lesson-tab-panel").forEach((p) => {
                p.hidden = p.id !== targetId;
              });
            }
            return;
          }
          const psBtn = e.target.closest("[data-ps-next], [data-ps-toggle-all], [data-ps-reset]");
          if (psBtn) {
            e.preventDefault();
            const card = psBtn.closest(".progressive-steps-card");
            if (card) {
              handleSwappedProgressiveStepsClick(card, psBtn);
            }
            return;
          }
        }

        if (state.quickEditOpen) {
          if (quickEditSession.linkPopoverOpen) {
            closeQuickEditLinkPopover({ restoreFocus: false });
          }
          const target = e.target && e.target.closest ? e.target.closest("[data-crh-editable='1']") : null;
          if (!target) {
            if (quickEditSession.activeEl) {
              commitEditableEl(quickEditSession.activeEl);
            }
            return;
          }
          if (e.target.closest("a")) {
            e.preventDefault();
          }
          if (target.getAttribute("contenteditable") !== "true") {
            if (quickEditSession.activeEl && quickEditSession.activeEl !== target) {
              commitEditableEl(quickEditSession.activeEl);
            }
            if (!target.dataset.crhOrigText) {
              target.dataset.crhOrigText = getCleanVisibleText(target);
              target.dataset.crhOrigHtml = target.innerHTML;
              target.dataset.crhOrigNormHtml = normalizeQuickEditHtmlForCompare(serializeQuickEditHtml(target));
              target.dataset.crhOrigFmt = getQuickEditFormattingSignature(target);
            }
            quickEditSession.preFocusHtml = target.innerHTML;
            quickEditSession.activeEl = target;
            target.setAttribute("contenteditable", "true");
            target.focus();
          }
          updateQuickEditFormatToolbar();
          return;
        }

        if (state.reviewPickMode) {
          const selText = (doc.getSelection ? doc.getSelection().toString() : "").trim();
          if (selText.length >= 3) return; // handled on mouseup
          const target = e.target && e.target.closest ? e.target.closest("[data-crh-pickable='1']") : null;
          if (!target) return;
          e.preventDefault();
          e.stopPropagation();
          const heading = getSectionHeadingForEl(target);
          const snippet = getCleanVisibleText(target).slice(0, 220);
          const tagSummary =
            target.classList.contains("diagram-container") || target.tagName === "FIGURE"
              ? "Diagram / visual"
              : target.tagName === "TABLE" || target.classList.contains("product-comparison-board")
                ? "Table / comparison"
                : heading || target.tagName.toLowerCase();
          captureReviewContext({
            sectionHeading: heading || tagSummary,
            quotedText: snippet,
            targetSummary: tagSummary,
          });
        }
      },
      true
    );

    doc.addEventListener("mouseup", () => {
      if (state.quickEditOpen && quickEditSession.activeEl) {
        updateQuickEditFormatToolbar();
      }
      if (!state.reviewPickMode) return;
      const sel = doc.getSelection ? doc.getSelection() : null;
      const selText = sel ? sel.toString().trim() : "";
      if (selText.length < 3) return;
      const anchorNode = sel.anchorNode;
      const anchorEl =
        anchorNode && anchorNode.nodeType === 1
          ? anchorNode
          : anchorNode && anchorNode.parentElement
            ? anchorNode.parentElement
            : null;
      const heading = getSectionHeadingForEl(anchorEl);
      captureReviewContext({
        sectionHeading: heading,
        quotedText: selText.slice(0, 320),
        targetSummary: heading || "Selected text",
      });
      try {
        sel.removeAllRanges();
      } catch (_) {}
    });

    doc.addEventListener("selectionchange", () => {
      if (state.quickEditOpen && quickEditSession.activeEl && !quickEditSession.linkPopoverOpen) {
        updateQuickEditFormatToolbar();
      }
    });

    doc.addEventListener(
      "input",
      () => {
        if (!state.quickEditOpen || !quickEditSession.activeEl) return;
        syncEditableElState(quickEditSession.activeEl);
        updateQuickEditFormatToolbar();
      },
      true
    );

    doc.addEventListener(
      "paste",
      (e) => {
        if (!state.quickEditOpen || !quickEditSession.activeEl) return;
        e.preventDefault();
        const plain = (e.clipboardData || window.clipboardData).getData("text/plain");
        if (typeof doc.execCommand === "function") {
          doc.execCommand("insertText", false, plain);
        }
        syncEditableElState(quickEditSession.activeEl);
      },
      true
    );

    doc.addEventListener(
      "keydown",
      (e) => {
        if (!state.quickEditOpen) return;
        const lowerKey = (e.key || "").toLowerCase();
        if ((e.ctrlKey || e.metaKey) && lowerKey === "s") {
          e.preventDefault();
          closeQuickEditLinkPopover({ restoreFocus: false });
          if (quickEditSession.activeEl) commitEditableEl(quickEditSession.activeEl);
          openQuickEditDiffModal();
          return;
        }
        const activeEl = quickEditSession.activeEl;
        if (!activeEl) return;
        if ((e.ctrlKey || e.metaKey) && lowerKey === "b") {
          e.preventDefault();
          toggleQuickEditBold();
          return;
        }
        if ((e.ctrlKey || e.metaKey) && lowerKey === "k") {
          e.preventDefault();
          openQuickEditLinkPopover();
          return;
        }
        if (e.key === "Escape") {
          e.preventDefault();
          if (quickEditSession.linkPopoverOpen) {
            closeQuickEditLinkPopover({ restoreFocus: true });
            return;
          }
          activeEl.innerHTML = quickEditSession.preFocusHtml;
          activeEl.removeAttribute("contenteditable");
          const canceled = activeEl;
          quickEditSession.activeEl = null;
          syncEditableElState(canceled);
          updateQuickEditFormatToolbar();
          return;
        }
        if (
          e.key === "Enter" &&
          (/^H[1-6]$/.test(activeEl.tagName) || e.ctrlKey || e.metaKey)
        ) {
          e.preventDefault();
          commitEditableEl(activeEl);
        }
      },
      true
    );

    doc.addEventListener(
      "keyup",
      () => {
        if (state.quickEditOpen && quickEditSession.activeEl) {
          updateQuickEditFormatToolbar();
        }
      },
      true
    );

    doc.addEventListener(
      "blur",
      (e) => {
        if (!state.quickEditOpen || quickEditSession.linkPopoverOpen) return;
        const target = e.target;
        if (target && target.dataset && target.dataset.crhEditable === "1") {
          commitEditableEl(target);
        }
      },
      true
    );

    syncIframeOverlayClasses();
  }

  // =========================================================================
  // PERSISTENT COURSE-WIDE REVIEW QUEUE DRAWER
  // =========================================================================
  const REVIEW_CAT_LABELS = {
    structural: "Layout / component",
    visual: "Diagram / visual",
    content: "Content rewrite",
    other: "Other",
  };

  function setReviewDrawerOpen(wantOpen, { announce = false } = {}) {
    const next = Boolean(wantOpen);
    if (next && state.swapDrawerOpen) {
      if (hasActiveSwapPreview()) {
        if (!confirmDiscardUnsaved({ checkHtml: false, checkInline: false, checkSwap: true, actionLabel: "open the Review Queue" })) {
          return;
        }
        clearSwapSession({ restoreDom: true });
      }
      setSwapDrawerOpen(false, { announce: false });
    }
    state.reviewDrawerOpen = next;
    els.reviewDrawer.classList.toggle("hidden", !next);
    els.reviewQueueBtn.classList.toggle("is-active", next);
    els.reviewQueueBtn.setAttribute("aria-pressed", String(next));
    syncTopbarMenusUi();
    if (!next && state.reviewPickMode) {
      setReviewPickMode(false, { announce: false });
    }
    if (next && state.currentCourseCode) {
      renderReviewDrawer();
    }
    if (announce) {
      showToast(next ? "Review queue open" : "Review queue closed");
    }
  }

  // =========================================================================
  // LIVE COMPONENT SWAP PREVIEW & CATALOG EXAMPLES
  // =========================================================================
  const DETECTED_LABELS = {
    table_5e: "5E · Reference table",
    comparison_2col_5c: "5C · 2-col board",
    comparison_3col_5d: "5D · 3-col board",
    tabs_5h: "5H · Tabbed switcher",
    topic_breakdown_3: "3 · Topic breakdown",
    progressive_steps_4f: "4F · Progressive steps",
    ref_cards_5a: "5A · Reference cards",
    checklist_5f: "5F · Checklist cards",
    faq_5g: "5G · FAQ card",
    admonition_note: "4A · Note callout",
    admonition_security: "4A · Security callout",
    admonition_warning: "4A · Warning callout",
    generic: "Selected block",
  };

  async function ensureComponentRegistry() {
    if (state.componentRegistry) return state.componentRegistry;
    try {
      const res = await fetch("/api/components", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.componentRegistry = await res.json();
    } catch (_) {
      state.componentRegistry = { catalog_available: false, live_components: [], catalog_widgets: [] };
    }
    return state.componentRegistry;
  }

  function detectClientComponentType(el) {
    if (!el) return "generic";
    const cls = (el.className || "").toString().toLowerCase();
    if (cls.includes("product-comparison-board")) {
      return el.querySelector(".card-col-3") ? "comparison_3col_5d" : "comparison_2col_5c";
    }
    if (cls.includes("lesson-tabs-card")) return "tabs_5h";
    if (cls.includes("progressive-steps-card")) return "progressive_steps_4f";
    if (cls.includes("topic-breakdown-list")) return "topic_breakdown_3";
    if (cls.includes("gdoc-ref-stack") || cls.includes("gdoc-ref-card")) return "ref_cards_5a";
    if (cls.includes("checklist-card-stack") || cls.includes("checklist-card")) return "checklist_5f";
    if (cls.includes("faq-card")) return "faq_5g";
    if (cls.includes("admonition")) {
      if (cls.includes("warning")) return "admonition_warning";
      if (cls.includes("security")) return "admonition_security";
      return "admonition_note";
    }
    if (cls.includes("comparison-table-wrapper") || el.tagName === "TABLE") return "table_5e";
    return "generic";
  }

  function initSwappedProgressiveSteps(card) {
    const items = Array.from(card.querySelectorAll(".progressive-step-item"));
    if (items.length === 0) return;
    card.dataset.psShown = "1";
    updateSwappedProgressiveStepsView(card);
  }

  function updateSwappedProgressiveStepsView(card) {
    const items = Array.from(card.querySelectorAll(".progressive-step-item"));
    const total = items.length;
    if (total === 0) return;
    const shown = Math.max(1, Math.min(total, Number(card.dataset.psShown || "1")));
    items.forEach((item, idx) => {
      item.classList.toggle("is-hidden-step", idx >= shown);
      item.classList.toggle("is-latest-step", idx === shown - 1);
    });
    const nextBtn = card.querySelector("[data-ps-next]");
    const toggleBtn = card.querySelector("[data-ps-toggle-all]");
    const resetBtn = card.querySelector("[data-ps-reset]");
    const counter = card.querySelector(".progressive-steps-counter");
    if (nextBtn) nextBtn.style.display = shown >= total ? "none" : "";
    if (toggleBtn) toggleBtn.textContent = shown >= total ? "Collapse to step 1" : "Show all";
    if (resetBtn) resetBtn.style.display = shown > 1 ? "" : "none";
    if (counter) counter.textContent = `Step ${shown} of ${total}`;
  }

  function handleSwappedProgressiveStepsClick(card, btn) {
    const total = card.querySelectorAll(".progressive-step-item").length;
    const cur = Math.max(1, Number(card.dataset.psShown || "1"));
    if (btn.hasAttribute("data-ps-next")) {
      card.dataset.psShown = String(Math.min(total, cur + 1));
    } else if (btn.hasAttribute("data-ps-reset")) {
      card.dataset.psShown = "1";
    } else if (btn.hasAttribute("data-ps-toggle-all")) {
      card.dataset.psShown = cur >= total ? "1" : String(total);
    }
    updateSwappedProgressiveStepsView(card);
  }

  function updateSwapControlsUi() {
    const hasPreview = hasActiveSwapPreview();
    els.swapCompBtn.classList.toggle("is-active", state.swapDrawerOpen || state.swapPickMode);
    els.swapCompBtn.setAttribute("aria-pressed", String(state.swapDrawerOpen || state.swapPickMode));
    els.swapCompDirtyDot.classList.toggle("hidden", !hasPreview);
    els.swapDrawerPickBtn.classList.toggle("is-active", state.swapPickMode);
    els.swapDrawerPickBtn.setAttribute("aria-pressed", String(state.swapPickMode));
    els.swapDrawerPickBtn.textContent = state.swapPickMode ? "Picking..." : "Pick block";
    els.swapCompBar.classList.toggle("hidden", !state.swapPickMode);
    syncTopbarMenusUi();
  }

  function setSwapPickMode(wantOn, { announce = false } = {}) {
    const next = Boolean(wantOn);
    if (next && state.htmlEditOpen) {
      setHtmlEditOpen(false, { announce: false });
    }
    if (next && state.quickEditOpen) {
      setQuickEditOpen(false, { announce: false });
    }
    if (next && state.reviewPickMode) {
      setReviewPickMode(false, { announce: false });
    }
    state.swapPickMode = next;
    installIframeOverlayBridge();
    syncIframeOverlayClasses();
    updateSwapControlsUi();
    if (announce && next) {
      showToast("Click any table, card, list, or callout on the page");
    }
  }

  function clearSwapSession({ restoreDom = true } = {}) {
    const sess = state.swapSession;
    if (sess && sess.currentEl && sess.currentEl.isConnected) {
      if (restoreDom && sess.activeTargetId && sess.origOuterHtml) {
        const doc = sess.currentEl.ownerDocument;
        const tpl = doc.createElement("template");
        tpl.innerHTML = sess.origOuterHtml.trim();
        const restored = tpl.content.firstElementChild;
        if (restored) {
          restored.dataset.crhSwappable = "1";
          delete restored.dataset.crhSwapSelected;
          delete restored.dataset.crhSwappedPreview;
          sess.currentEl.replaceWith(restored);
        }
      } else {
        delete sess.currentEl.dataset.crhSwapSelected;
      }
    }
    state.swapSession = null;
    updateSwapControlsUi();
    renderSwapDrawer();
  }

  async function setSwapDrawerOpen(wantOpen, { announce = false, enablePick = false } = {}) {
    const next = Boolean(wantOpen);
    if (next && state.htmlEditOpen) {
      await setHtmlEditOpen(false, { announce: false });
    }
    if (next && state.quickEditOpen) {
      if (hasUnsavedInline()) {
        if (!confirmDiscardUnsaved({ checkHtml: false, checkInline: true, checkSwap: false, actionLabel: "open Component Swap" })) {
          return;
        }
        revertInlineEdits({ confirm: false, silent: true });
      }
      setQuickEditOpen(false, { announce: false });
    }
    if (next && state.reviewDrawerOpen) {
      setReviewDrawerOpen(false, { announce: false });
    }
    if (!next && hasActiveSwapPreview()) {
      if (!confirmDiscardUnsaved({ checkHtml: false, checkInline: false, checkSwap: true, actionLabel: "close Component Swap" })) {
        return;
      }
      clearSwapSession({ restoreDom: true });
    } else if (!next) {
      clearSwapSession({ restoreDom: false });
    }

    state.swapDrawerOpen = next;
    els.swapDrawer.classList.toggle("hidden", !next);
    if (!next) {
      setSwapPickMode(false, { announce: false });
    } else {
      await ensureComponentRegistry();
      installIframeOverlayBridge();
      if (enablePick) {
        setSwapPickMode(true, { announce: false });
      }
      renderSwapDrawer();
    }
    updateSwapControlsUi();
    if (announce) {
      showToast(next ? "Click any block on the page to preview another component" : "Component swap closed");
    }
  }

  function selectSwapBlock(el, { preferredTab = "" } = {}) {
    if (!el || !el.isConnected) return;
    // If switching from another block that has an active temporary swap, restore the old block first
    if (state.swapSession && state.swapSession.currentEl && state.swapSession.currentEl !== el) {
      if (hasActiveSwapPreview()) {
        clearSwapSession({ restoreDom: true });
      } else if (state.swapSession.currentEl.isConnected) {
        delete state.swapSession.currentEl.dataset.crhSwapSelected;
      }
    }

    // Clone cleanly without temporary data-crh-* attributes for accurate source HTML capture
    const cleanClone = el.cloneNode(true);
    ["crhSwappable", "crhSwapSelected", "crhSwappedPreview", "crhPickable", "crhEditable", "crhBlockKey"].forEach(
      (k) => {
        delete cleanClone.dataset[k];
      }
    );
    cleanClone.querySelectorAll("[data-crh-editable], [data-crh-pickable], [data-crh-swappable]").forEach((child) => {
      delete child.dataset.crhEditable;
      delete child.dataset.crhBlockKey;
      delete child.dataset.crhPickable;
      delete child.dataset.crhSwappable;
    });

    const detected = detectClientComponentType(el);
    const heading = getSectionHeadingForEl(el);
    const visibleText = getCleanVisibleText(el);

    el.dataset.crhSwapSelected = "1";
    state.swapSession = {
      currentEl: el,
      origOuterHtml: cleanClone.outerHTML,
      elementId: el.id || "",
      tagName: el.tagName.toLowerCase(),
      sectionHeading: heading || visibleText.slice(0, 64),
      visibleText,
      detectedComponent: detected,
      activeTargetId: "",
      lastPreview: null,
      loading: false,
    };

    if (preferredTab === "catalog" || preferredTab === "live") {
      state.swapTab = preferredTab;
    } else if (
      el.classList.contains("diagram-container") ||
      el.classList.contains("process-walkthrough-card") ||
      el.classList.contains("state-machine-card") ||
      el.classList.contains("kc-choice-card") ||
      el.classList.contains("kc-classify-card") ||
      el.classList.contains("kc-order-card")
    ) {
      state.swapTab = "catalog";
    } else {
      state.swapTab = "live";
    }

    // Turn off pick overlay once a block is selected so swapped tabs/steppers/FAQ are immediately clickable
    state.swapPickMode = false;
    syncIframeOverlayClasses();

    if (!state.swapDrawerOpen) {
      state.swapDrawerOpen = true;
      els.swapDrawer.classList.remove("hidden");
      if (state.reviewDrawerOpen) setReviewDrawerOpen(false, { announce: false });
    }
    ensureComponentRegistry().then(() => {
      updateSwapControlsUi();
      renderSwapDrawer();
    });
  }

  function restoreSwapOriginal({ announce = true } = {}) {
    const sess = state.swapSession;
    if (!sess || !sess.activeTargetId || !sess.currentEl || !sess.currentEl.isConnected) return;
    const doc = sess.currentEl.ownerDocument;
    const tpl = doc.createElement("template");
    tpl.innerHTML = sess.origOuterHtml.trim();
    const restored = tpl.content.firstElementChild;
    if (restored) {
      restored.dataset.crhSwappable = "1";
      restored.dataset.crhSwapSelected = "1";
      sess.currentEl.replaceWith(restored);
      sess.currentEl = restored;
    }
    sess.activeTargetId = "";
    sess.lastPreview = null;
    updateSwapControlsUi();
    renderSwapDrawer();
    if (announce) showToast("Restored original component");
  }

  async function previewComponentSwap(targetComponentId) {
    const sess = state.swapSession;
    if (!sess || !sess.currentEl || !sess.currentEl.isConnected || sess.loading) return;
    if (!state.currentCourseCode || !state.currentFilename) return;

    if (targetComponentId === sess.detectedComponent && sess.activeTargetId) {
      restoreSwapOriginal({ announce: true });
      return;
    }

    const course = getCourse(state.currentCourseCode);
    const currentPage = course ? course.pages.find((p) => p.filename === state.currentFilename) : null;
    const matchedMd = (currentPage && currentPage.markdown_file) || "";

    sess.loading = true;
    renderSwapDrawer();

    try {
      const res = await fetch(
        `/api/courses/${encodeURIComponent(state.currentCourseCode)}/components/preview`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            html_file: state.currentFilename,
            markdown_file: matchedMd,
            target_component_id: targetComponentId,
            block_html: sess.origOuterHtml,
            element_id: sess.elementId,
            tag_name: sess.tagName,
            section_heading: sess.sectionHeading,
            visible_text: sess.visibleText,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      if (state.swapSession !== sess || !sess.currentEl || !sess.currentEl.isConnected) return;

      const doc = sess.currentEl.ownerDocument;
      const tpl = doc.createElement("template");
      tpl.innerHTML = (data.preview_html || "").trim();
      const nextEl = tpl.content.firstElementChild;
      if (!nextEl) throw new Error("Empty preview markup returned");

      nextEl.dataset.crhSwappable = "1";
      nextEl.dataset.crhSwapSelected = "1";
      nextEl.dataset.crhSwappedPreview = "1";
      sess.currentEl.replaceWith(nextEl);
      sess.currentEl = nextEl;
      sess.activeTargetId = targetComponentId;
      sess.lastPreview = data;

      if (nextEl.classList.contains("progressive-steps-card")) {
        initSwappedProgressiveSteps(nextEl);
      }

      try {
        nextEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
      } catch (_) {}

      const compName = (data.target_component && data.target_component.name) || targetComponentId;
      showToast(`Previewing as ${compName}`);
    } catch (err) {
      showToast(`Could not preview component (${err.message})`);
    } finally {
      sess.loading = false;
      updateSwapControlsUi();
      renderSwapDrawer();
    }
  }

  function openSwapDiffModal() {
    const sess = state.swapSession;
    if (!sess || !sess.lastPreview || !sess.lastPreview.html || !sess.lastPreview.html.can_save) {
      showToast("Preview a swappable component first");
      return;
    }
    const data = sess.lastPreview;
    const htmlEntry = {
      ...data.html,
      modified: data.html.proposed,
      matched: [],
      unmatched: [],
    };
    const mdEntry =
      data.markdown && data.markdown.available
        ? {
            ...data.markdown,
            modified: data.markdown.proposed,
            matched: [],
            unmatched: data.markdown.changed
              ? []
              : [
                  {
                    label: "Markdown component note",
                    reason: data.markdown.reason || "No matching component note found in Markdown",
                  },
                ],
          }
        : null;

    showUnifiedDiffModal({
      direction: "component_swap",
      courseCode: state.currentCourseCode,
      activeTab: "html",
      html: htmlEntry,
      markdown: mdEntry,
      saving: false,
    });
  }

  async function queueComponentSwapForJetski(compMeta) {
    if (!state.currentCourseCode || !state.currentFilename) return;
    const sess = state.swapSession;
    const targetTitle = (sess && sess.sectionHeading) || "selected section";
    const snippet = sess ? sess.visibleText.slice(0, 220) : "";
    const cat = compMeta.group === "diagram" ? "visual" : "structural";
    const note =
      compMeta.mode === "queue"
        ? `Redesign "${targetTitle}" using Component ${compMeta.code} (${compMeta.name}) from component_catalog.html, keeping existing lesson facts and updating Markdown, Google Docs, and HTML.`
        : `Swap "${targetTitle}" to Component ${compMeta.code} (${compMeta.name}), updating HTML and the paired Markdown / Google Docs component note.`;

    await addReviewItemFromComposer({
      sectionHeading: targetTitle,
      quotedText: snippet,
      targetSummary: `Component ${compMeta.code}: ${compMeta.name}`,
      category: cat,
      note,
    });
  }

  function openCatalogPreviewModal(widget) {
    state.catalogModalWidget = widget;
    els.catalogModalTitle.textContent = `Component ${widget.code} · ${widget.name}`;
    els.catalogModalSubtitle.textContent = widget.short_desc || "";
    els.catalogOpenFullLink.href = widget.catalog_url || "/api/component-catalog";
    els.catalogFrame.src = widget.catalog_url || "/api/component-catalog";
    els.catalogModal.classList.remove("hidden");
  }

  function closeCatalogPreviewModal() {
    state.catalogModalWidget = null;
    els.catalogModal.classList.add("hidden");
    els.catalogFrame.src = "about:blank";
  }

  function renderSwapDrawer() {
    const sess = state.swapSession;
    const reg = state.componentRegistry || { live_components: [], catalog_widgets: [] };

    els.swapTabLive.classList.toggle("is-active", state.swapTab === "live");
    els.swapTabLive.setAttribute("aria-selected", String(state.swapTab === "live"));
    els.swapTabCatalog.classList.toggle("is-active", state.swapTab === "catalog");
    els.swapTabCatalog.setAttribute("aria-selected", String(state.swapTab === "catalog"));

    if (!sess) {
      els.swapTargetEmpty.classList.remove("hidden");
      els.swapTargetCard.classList.add("hidden");
      els.swapPreviewNote.classList.add("hidden");
      els.swapResetBtn.disabled = true;
      els.swapQueueBtn.disabled = true;
      els.swapSaveBtn.disabled = true;
    } else {
      els.swapTargetEmpty.classList.add("hidden");
      els.swapTargetCard.classList.remove("hidden");
      els.swapDetectedBadge.textContent = DETECTED_LABELS[sess.detectedComponent] || "Selected block";
      els.swapRestoreOriginalBtn.classList.toggle("hidden", !sess.activeTargetId);
      els.swapTargetTitle.textContent = sess.sectionHeading || "Selected block";
      els.swapTargetSnippet.textContent = sess.visibleText.slice(0, 160);

      const preview = sess.lastPreview;
      if (preview && sess.activeTargetId) {
        els.swapPreviewNote.classList.remove("hidden");
        if (!preview.html || !preview.html.can_save) {
          els.swapPreviewNote.className = "swap-preview-note is-warning";
          els.swapPreviewNote.textContent =
            (preview.html && preview.html.reason) ||
            "Preview active — click Queue for Jetski to apply this swap safely.";
        } else if (preview.markdown && preview.markdown.available && preview.markdown.changed) {
          els.swapPreviewNote.className = "swap-preview-note";
          els.swapPreviewNote.textContent =
            "Live preview active — saving will update both HTML and the Markdown / Google Doc component note.";
        } else {
          els.swapPreviewNote.className = "swap-preview-note";
          els.swapPreviewNote.textContent =
            "Live preview active — click Review diff & save to apply to HTML, or Reset to revert.";
        }
      } else {
        els.swapPreviewNote.classList.add("hidden");
      }

      els.swapResetBtn.disabled = !sess.activeTargetId || sess.loading;
      els.swapQueueBtn.disabled = !sess.activeTargetId || sess.loading;
      els.swapSaveBtn.disabled =
        !sess.activeTargetId ||
        sess.loading ||
        !(preview && preview.html && preview.html.can_save);
    }

    els.swapOptionsList.innerHTML = "";
    const frag = document.createDocumentFragment();

    if (state.swapTab === "live") {
      const liveComps = Array.isArray(reg.live_components) ? reg.live_components : [];
      const groups = [
        { key: "layout", title: "Structured layouts & tables" },
        { key: "callout", title: "Callouts, FAQs & checklists" },
      ];
      groups.forEach((grp) => {
        const items = liveComps.filter((c) => c.group === grp.key);
        if (items.length === 0) return;
        const h = document.createElement("div");
        h.className = "swap-group-heading";
        h.textContent = grp.title;
        frag.appendChild(h);

        items.forEach((comp) => {
          const isCurrent = Boolean(sess && sess.detectedComponent === comp.id && !sess.activeTargetId);
          const isPreviewing = Boolean(sess && sess.activeTargetId === comp.id);
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className =
            "swap-option-card" +
            (isCurrent ? " is-current" : "") +
            (isPreviewing ? " is-previewing" : "");
          btn.disabled = !sess || sess.loading;

          const head = document.createElement("div");
          head.className = "swap-option-head";
          const titleRow = document.createElement("div");
          titleRow.className = "swap-option-title-row";
          const codeEl = document.createElement("span");
          codeEl.className = "swap-option-code";
          codeEl.textContent = comp.code;
          const nameEl = document.createElement("span");
          nameEl.className = "swap-option-name";
          nameEl.textContent = comp.name;
          titleRow.appendChild(codeEl);
          titleRow.appendChild(nameEl);
          head.appendChild(titleRow);

          if (isPreviewing) {
            const st = document.createElement("span");
            st.className = "swap-option-state";
            st.textContent = "Previewing";
            head.appendChild(st);
          } else if (isCurrent) {
            const st = document.createElement("span");
            st.className = "swap-option-state";
            st.textContent = "Current";
            head.appendChild(st);
          }

          const desc = document.createElement("p");
          desc.className = "swap-option-desc";
          desc.textContent = comp.short_desc;

          btn.appendChild(head);
          btn.appendChild(desc);
          btn.addEventListener("click", () => {
            previewComponentSwap(comp.id);
          });
          frag.appendChild(btn);
        });
      });
    } else {
      const widgets = Array.isArray(reg.catalog_widgets) ? reg.catalog_widgets : [];
      const groups = [
        { key: "diagram", title: "Interactive diagrams" },
        { key: "widget", title: "Interactive simulators" },
        { key: "assessment", title: "Interactive knowledge checks" },
      ];
      groups.forEach((grp) => {
        const items = widgets.filter((w) => w.group === grp.key);
        if (items.length === 0) return;
        const h = document.createElement("div");
        h.className = "swap-group-heading";
        h.textContent = grp.title;
        frag.appendChild(h);

        items.forEach((widget) => {
          const card = document.createElement("div");
          card.className = "swap-option-card swap-option-card--catalog";

          const head = document.createElement("div");
          head.className = "swap-option-head";
          const titleRow = document.createElement("div");
          titleRow.className = "swap-option-title-row";
          const codeEl = document.createElement("span");
          codeEl.className = "swap-option-code";
          codeEl.textContent = widget.code;
          const nameEl = document.createElement("span");
          nameEl.className = "swap-option-name";
          nameEl.textContent = widget.name;
          titleRow.appendChild(codeEl);
          titleRow.appendChild(nameEl);
          head.appendChild(titleRow);

          const desc = document.createElement("p");
          desc.className = "swap-option-desc";
          desc.textContent = widget.short_desc;

          const actions = document.createElement("div");
          actions.className = "swap-option-actions";

          if (reg.catalog_available) {
            const exBtn = document.createElement("button");
            exBtn.type = "button";
            exBtn.className = "btn-inline";
            exBtn.textContent = "Preview example";
            exBtn.addEventListener("click", () => openCatalogPreviewModal(widget));
            actions.appendChild(exBtn);
          }

          const queueBtn = document.createElement("button");
          queueBtn.type = "button";
          queueBtn.className = "btn-inline btn-inline-primary";
          queueBtn.textContent = "Queue for Jetski";
          queueBtn.addEventListener("click", async () => {
            await queueComponentSwapForJetski(widget);
          });
          actions.appendChild(queueBtn);

          card.appendChild(head);
          card.appendChild(desc);
          card.appendChild(actions);
          frag.appendChild(card);
        });
      });
    }

    els.swapOptionsList.appendChild(frag);
  }

  async function jumpToMarkdownComponentSwap(compIdx) {
    const ann = state.mdComponentAnnotations[compIdx];
    if (!ann) return;

    if (state.htmlEditOpen) {
      await setHtmlEditOpen(false, { announce: false });
    }
    installIframeOverlayBridge();

    let doc = null;
    try {
      doc = els.pageFrame.contentDocument;
    } catch (_) {
      doc = null;
    }
    const root = doc ? doc.querySelector("main") || doc.body : null;
    let matched = null;

    if (root) {
      // 1. Direct #id match from *[Component ... (#some-id)]*
      if (ann.elementIdHint) {
        matched = doc.getElementById(ann.elementIdHint);
      }

      // 2. Match following heading in HTML, then grab nearest swappable sibling/descendant
      if (!matched && ann.nextHeading) {
        const targetNorm = ann.nextHeading.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        const headings = Array.from(root.querySelectorAll("h1, h2, h3, h4"));
        const hitH = headings.find((h) => {
          const t = getCleanVisibleText(h).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
          return t === targetNorm || (targetNorm.length >= 6 && t.includes(targetNorm));
        });
        if (hitH) {
          let sib = hitH.nextElementSibling;
          let steps = 0;
          while (sib && steps < 8) {
            if (/^H[1-2]$/.test(sib.tagName)) break;
            if (ann.classHint && (sib.classList.contains(ann.classHint) || sib.querySelector(`.${ann.classHint}`))) {
              matched = sib.classList.contains(ann.classHint) ? sib : sib.querySelector(`.${ann.classHint}`);
              break;
            }
            if (sib.dataset && sib.dataset.crhSwappable === "1") {
              matched = sib;
              break;
            }
            const inner = sib.querySelector && sib.querySelector("[data-crh-swappable='1']");
            if (inner) {
              matched = inner;
              break;
            }
            sib = sib.nextElementSibling;
            steps += 1;
          }
        }
      }

      // 3. Match by snippet text inside any swappable block
      if (!matched && ann.nextSnippet) {
        const probe = ann.nextSnippet.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 36);
        if (probe.length >= 10) {
          const blocks = Array.from(root.querySelectorAll("[data-crh-swappable='1']"));
          matched = blocks.find((b) =>
            getCleanVisibleText(b).toLowerCase().replace(/[^a-z0-9]+/g, " ").includes(probe)
          );
        }
      }
    }

    const catalogCodes = new Set(["4A", "4B", "4C", "4D", "4E", "4G", "5I", "6A", "7A", "7B"]);
    const preferredTab = catalogCodes.has(ann.codeHint) ? "catalog" : "live";

    if (matched) {
      matched.dataset.crhSwappable = "1";
      try {
        matched.scrollIntoView({ behavior: "smooth", block: "center" });
      } catch (_) {}
      selectSwapBlock(matched, { preferredTab });
      showToast("Selected block — choose a component to preview live");
    } else {
      state.swapTab = preferredTab;
      await setSwapDrawerOpen(true, { announce: false, enablePick: true });
      showToast("Click the matching block on the HTML preview to swap it");
    }
  }

  function captureReviewContext({ sectionHeading = "", quotedText = "", targetSummary = "" }) {
    state.reviewCaptured = {
      sectionHeading: sectionHeading.trim(),
      quotedText: quotedText.trim(),
      targetSummary: targetSummary.trim(),
    };
    if (!state.reviewDrawerOpen) {
      setReviewDrawerOpen(true, { announce: false });
    }
    renderReviewCapturedContext();
    if (targetSummary === "Diagram / visual") {
      els.reviewCategorySelect.value = "visual";
    } else if (targetSummary === "Table / comparison") {
      els.reviewCategorySelect.value = "structural";
    }
    els.reviewNoteInput.focus();
    showToast("Captured target — write your request and click Add");
  }

  function renderReviewCapturedContext() {
    const cap = state.reviewCaptured;
    if (!cap || (!cap.sectionHeading && !cap.quotedText)) {
      els.reviewCapturedContext.classList.add("hidden");
      return;
    }
    els.reviewCapturedContext.classList.remove("hidden");
    els.reviewCapturedSection.textContent = cap.sectionHeading || cap.targetSummary || "Selected area";
    if (cap.quotedText) {
      els.reviewCapturedQuote.textContent = `"${cap.quotedText}"`;
      els.reviewCapturedQuote.classList.remove("hidden");
    } else {
      els.reviewCapturedQuote.classList.add("hidden");
    }
  }

  function updateReviewBadges() {
    const openCount = state.reviewsData ? state.reviewsData.open_count || 0 : 0;
    const resolvedCount = state.reviewsData ? state.reviewsData.resolved_count || 0 : 0;
    els.reviewQueueBadge.textContent = String(openCount);
    els.reviewQueueBadge.classList.toggle("hidden", openCount === 0);
    els.reviewDrawerOpenPill.textContent = `${openCount} open`;
    els.reviewStatusOpen.textContent = `Open (${openCount})`;
    els.reviewStatusResolved.textContent = `Resolved (${resolvedCount})`;
    els.copyJetskiPromptBtn.disabled = openCount === 0;
    syncTopbarMenusUi();
  }

  async function fetchCourseReviews(courseCode) {
    if (!courseCode) return;
    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/reviews`, { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (courseCode !== state.currentCourseCode) return;
      state.reviewsData = data;
      updateReviewBadges();
      renderReviewDrawer();
    } catch (_) {
      // Ignore quietly if course has no queue yet
    }
  }

  function renderReviewDrawer() {
    const course = getCourse(state.currentCourseCode);
    const currentPage = course ? course.pages.find((p) => p.filename === state.currentFilename) : null;
    els.reviewComposerPage.textContent = currentPage
      ? `${currentPage.badge}: ${currentPage.label}`
      : state.currentFilename || "Current page";

    els.reviewStatusOpen.classList.toggle("is-active", state.reviewStatusFilter === "open");
    els.reviewStatusOpen.setAttribute("aria-pressed", String(state.reviewStatusFilter === "open"));
    els.reviewStatusResolved.classList.toggle("is-active", state.reviewStatusFilter === "resolved");
    els.reviewStatusResolved.setAttribute("aria-pressed", String(state.reviewStatusFilter === "resolved"));

    els.reviewScopePage.classList.toggle("is-active", state.reviewScopeFilter === "page");
    els.reviewScopePage.setAttribute("aria-pressed", String(state.reviewScopeFilter === "page"));
    els.reviewScopeCourse.classList.toggle("is-active", state.reviewScopeFilter === "course");
    els.reviewScopeCourse.setAttribute("aria-pressed", String(state.reviewScopeFilter === "course"));

    renderReviewCapturedContext();
    updateReviewBadges();

    const items = (state.reviewsData && Array.isArray(state.reviewsData.items)) ? state.reviewsData.items : [];
    const filtered = items.filter((it) => {
      const statusOk =
        state.reviewStatusFilter === "resolved"
          ? it.status === "resolved"
          : it.status !== "resolved";
      const scopeOk =
        state.reviewScopeFilter === "course" || it.page_filename === state.currentFilename;
      return statusOk && scopeOk;
    });

    els.reviewList.innerHTML = "";
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "review-empty";
      empty.textContent =
        state.reviewStatusFilter === "resolved"
          ? "No resolved requests yet."
          : "No open requests here. Use Quick edit for wording fixes, or click Pick on page to log a layout, diagram, or structural change for Jetski.";
      els.reviewList.appendChild(empty);
      return;
    }

    const frag = document.createDocumentFragment();
    filtered.forEach((item) => {
      const card = document.createElement("article");
      card.className = "review-card" + (item.status === "resolved" ? " is-resolved" : "");

      const top = document.createElement("div");
      top.className = "review-card-top";
      const tags = document.createElement("div");
      tags.className = "review-card-tags";

      const pageBtn = document.createElement("button");
      pageBtn.type = "button";
      pageBtn.className = "review-page-link";
      pageBtn.textContent = item.page_label || item.page_filename;
      pageBtn.title = `Open ${item.page_filename}`;
      pageBtn.addEventListener("click", () => {
        if (state.currentCourseCode && item.page_filename && item.page_filename !== state.currentFilename) {
          selectPage(state.currentCourseCode, item.page_filename, { pushHash: true });
        }
      });
      tags.appendChild(pageBtn);

      const catPill = document.createElement("span");
      catPill.className = "review-cat-pill";
      catPill.textContent = REVIEW_CAT_LABELS[item.category] || item.category || "Request";
      tags.appendChild(catPill);

      top.appendChild(tags);

      if (item.line_hint) {
        const lineEl = document.createElement("span");
        lineEl.className = "review-line-pill";
        lineEl.textContent = item.line_hint;
        top.appendChild(lineEl);
      }
      card.appendChild(top);

      if (item.section_heading) {
        const sec = document.createElement("div");
        sec.className = "review-card-section";
        sec.textContent = item.section_heading;
        card.appendChild(sec);
      }

      if (item.quoted_text) {
        const q = document.createElement("blockquote");
        q.className = "review-card-quote";
        q.textContent = `"${item.quoted_text}"`;
        card.appendChild(q);
      }

      const noteEl = document.createElement("p");
      noteEl.className = "review-card-note";
      noteEl.textContent = item.note;
      card.appendChild(noteEl);

      const actions = document.createElement("div");
      actions.className = "review-card-actions";
      const timeEl = document.createElement("span");
      timeEl.className = "review-card-time";
      timeEl.textContent = formatRelativeTime(item.updated_at || item.created_at);

      const btns = document.createElement("div");
      btns.className = "review-card-btns";

      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.className = "btn-inline";
      toggleBtn.textContent = item.status === "resolved" ? "Reopen" : "Resolve";
      toggleBtn.addEventListener("click", () => {
        patchReviewItem(item.id, { status: item.status === "resolved" ? "open" : "resolved" });
      });

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn-inline";
      editBtn.textContent = "Edit";
      editBtn.addEventListener("click", () => {
        const nextNote = window.prompt("Edit review request:", item.note);
        if (nextNote !== null && nextNote.trim() && nextNote.trim() !== item.note) {
          patchReviewItem(item.id, { note: nextNote.trim() });
        }
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn-inline";
      delBtn.textContent = "Delete";
      delBtn.addEventListener("click", () => {
        if (window.confirm("Delete this review request?")) {
          deleteReviewItem(item.id);
        }
      });

      btns.appendChild(toggleBtn);
      btns.appendChild(editBtn);
      btns.appendChild(delBtn);

      actions.appendChild(timeEl);
      actions.appendChild(btns);
      card.appendChild(actions);
      frag.appendChild(card);
    });
    els.reviewList.appendChild(frag);
  }

  async function addReviewItemFromComposer(overrideData = null) {
    const course = getCourse(state.currentCourseCode);
    if (!course || !state.currentFilename) return;
    const note = overrideData ? overrideData.note : els.reviewNoteInput.value.trim();
    if (!note) {
      showToast("Write a short note describing the change first");
      els.reviewNoteInput.focus();
      return;
    }
    const currentPage = course.pages.find((p) => p.filename === state.currentFilename);
    const cap = overrideData || state.reviewCaptured || {};

    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(course.code)}/reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          page_filename: state.currentFilename,
          page_label: currentPage ? currentPage.label : state.currentFilename,
          markdown_file: (currentPage && currentPage.markdown_file) || state.currentMarkdownFile || "",
          section_heading: cap.sectionHeading || "",
          quoted_text: cap.quotedText || "",
          target_summary: cap.targetSummary || "",
          category: (overrideData && overrideData.category) || els.reviewCategorySelect.value || "structural",
          note,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!overrideData) {
        els.reviewNoteInput.value = "";
        state.reviewCaptured = null;
      }
      state.reviewStatusFilter = "open";
      await fetchCourseReviews(course.code);
      showToast("Added request to course review queue");
    } catch (err) {
      showToast(`Could not save review request (${err.message})`);
    }
  }

  async function patchReviewItem(reviewId, updates) {
    if (!state.currentCourseCode) return;
    try {
      const res = await fetch(
        `/api/courses/${encodeURIComponent(state.currentCourseCode)}/reviews/${encodeURIComponent(reviewId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updates),
        }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await fetchCourseReviews(state.currentCourseCode);
    } catch (err) {
      showToast(`Could not update request (${err.message})`);
    }
  }

  async function deleteReviewItem(reviewId) {
    if (!state.currentCourseCode) return;
    try {
      const res = await fetch(
        `/api/courses/${encodeURIComponent(state.currentCourseCode)}/reviews/${encodeURIComponent(reviewId)}`,
        { method: "DELETE" }
      );
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await fetchCourseReviews(state.currentCourseCode);
      showToast("Deleted review request");
    } catch (err) {
      showToast(`Could not delete request (${err.message})`);
    }
  }

  async function copyJetskiPrompt() {
    if (!state.reviewsData || !state.currentCourseCode) return;
    const openCount = state.reviewsData.open_count || 0;
    const filePath = state.reviewsData.reviews_file || "";
    const prompt = `Apply the ${openCount} open CLS ID Hub review queue item${openCount === 1 ? "" : "s"} for ${state.currentCourseCode} from ${filePath} across Markdown, Google Docs, and HTML, then mark completed items resolved.`;
    try {
      await navigator.clipboard.writeText(prompt);
      showToast("Copied 1-line Jetski prompt");
    } catch (_) {
      window.prompt("Copy this 1-line prompt into Jetski:", prompt);
    }
  }

  // =========================================================================
  // UNIFIED LINE DIFF ENGINE (LCS WITH PREFIX/SUFFIX TRIMMING)
  // =========================================================================
  function computeLineDiffOps(oldText, newText) {
    const a = oldText.split("\n");
    const b = newText.split("\n");
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) {
      start++;
    }
    let aEnd = a.length;
    let bEnd = b.length;
    while (aEnd > start && bEnd > start && a[aEnd - 1] === b[bEnd - 1]) {
      aEnd--;
      bEnd--;
    }

    const ops = [];
    for (let i = 0; i < start; i++) {
      ops.push({ type: "eq", oldLn: i + 1, newLn: i + 1, text: a[i] });
    }

    const aMid = a.slice(start, aEnd);
    const bMid = b.slice(start, bEnd);
    const m = aMid.length;
    const n = bMid.length;

    if (m === 0 && n === 0) {
      return ops;
    }

    if (m * n <= 250000) {
      const cols = n + 1;
      const dp = new Int32Array((m + 1) * cols);
      for (let i = m - 1; i >= 0; i--) {
        const rowOff = i * cols;
        const nextOff = (i + 1) * cols;
        for (let j = n - 1; j >= 0; j--) {
          if (aMid[i] === bMid[j]) {
            dp[rowOff + j] = dp[nextOff + j + 1] + 1;
          } else {
            const down = dp[nextOff + j];
            const right = dp[rowOff + j + 1];
            dp[rowOff + j] = down >= right ? down : right;
          }
        }
      }

      let i = 0;
      let j = 0;
      while (i < m && j < n) {
        if (aMid[i] === bMid[j]) {
          ops.push({ type: "eq", oldLn: start + i + 1, newLn: start + j + 1, text: aMid[i] });
          i++;
          j++;
        } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
          ops.push({ type: "del", oldLn: start + i + 1, newLn: null, text: aMid[i] });
          i++;
        } else {
          ops.push({ type: "add", oldLn: null, newLn: start + j + 1, text: bMid[j] });
          j++;
        }
      }
      while (i < m) {
        ops.push({ type: "del", oldLn: start + i + 1, newLn: null, text: aMid[i] });
        i++;
      }
      while (j < n) {
        ops.push({ type: "add", oldLn: null, newLn: start + j + 1, text: bMid[j] });
        j++;
      }
    } else {
      for (let i = 0; i < m; i++) {
        ops.push({ type: "del", oldLn: start + i + 1, newLn: null, text: aMid[i] });
      }
      for (let j = 0; j < n; j++) {
        ops.push({ type: "add", oldLn: null, newLn: start + j + 1, text: bMid[j] });
      }
    }

    for (let k = 0; k < a.length - aEnd; k++) {
      ops.push({ type: "eq", oldLn: aEnd + k + 1, newLn: bEnd + k + 1, text: a[aEnd + k] });
    }
    return ops;
  }

  function buildDiffHunks(oldText, newText, contextLines = 3) {
    const ops = computeLineDiffOps(oldText, newText);
    let added = 0;
    let removed = 0;
    const changedIndices = [];
    ops.forEach((op, idx) => {
      if (op.type === "add") {
        added++;
        changedIndices.push(idx);
      } else if (op.type === "del") {
        removed++;
        changedIndices.push(idx);
      }
    });

    if (changedIndices.length === 0) {
      return { added: 0, removed: 0, hunks: [] };
    }

    const ranges = [];
    changedIndices.forEach((idx) => {
      const lo = Math.max(0, idx - contextLines);
      const hi = Math.min(ops.length - 1, idx + contextLines);
      if (ranges.length === 0 || lo > ranges[ranges.length - 1][1] + 1) {
        ranges.push([lo, hi]);
      } else {
        ranges[ranges.length - 1][1] = Math.max(ranges[ranges.length - 1][1], hi);
      }
    });

    const hunks = ranges.map(([lo, hi]) => {
      const slice = ops.slice(lo, hi + 1);
      const firstOld = slice.find((r) => r.oldLn !== null);
      const firstNew = slice.find((r) => r.newLn !== null);
      const oldCount = slice.filter((r) => r.type !== "add").length;
      const newCount = slice.filter((r) => r.type !== "del").length;
      const oldStart = firstOld ? firstOld.oldLn : 1;
      const newStart = firstNew ? firstNew.newLn : 1;
      return {
        header: `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`,
        rows: slice,
      };
    });

    return { added, removed, hunks };
  }

  function renderDiffInto(container, oldText, newText) {
    const diff = buildDiffHunks(oldText, newText, 3);
    container.innerHTML = "";
    if (diff.hunks.length === 0) {
      const empty = document.createElement("div");
      empty.className = "diff-empty";
      empty.textContent = "No differences found.";
      container.appendChild(empty);
      return diff;
    }

    const frag = document.createDocumentFragment();
    diff.hunks.forEach((hunk) => {
      const hdr = document.createElement("div");
      hdr.className = "diff-hunk-header";
      hdr.textContent = hunk.header;
      frag.appendChild(hdr);

      const block = document.createElement("div");
      block.className = "diff-lines";
      hunk.rows.forEach((row) => {
        const lineEl = document.createElement("div");
        lineEl.className =
          "diff-row" +
          (row.type === "add" ? " diff-row--add" : row.type === "del" ? " diff-row--del" : "");

        const oldCell = document.createElement("span");
        oldCell.className = "diff-ln";
        oldCell.textContent = row.oldLn === null ? "" : String(row.oldLn);

        const newCell = document.createElement("span");
        newCell.className = "diff-ln";
        newCell.textContent = row.newLn === null ? "" : String(row.newLn);

        const signCell = document.createElement("span");
        signCell.className = "diff-sign";
        signCell.textContent = row.type === "add" ? "+" : row.type === "del" ? "-" : " ";

        const codeCell = document.createElement("span");
        codeCell.className = "diff-code";
        codeCell.textContent = row.text;

        lineEl.appendChild(oldCell);
        lineEl.appendChild(newCell);
        lineEl.appendChild(signCell);
        lineEl.appendChild(codeCell);
        block.appendChild(lineEl);
      });
      frag.appendChild(block);
    });

    container.appendChild(frag);
    return diff;
  }

  // =========================================================================
  // REVIEW DIFF & SAVE MODAL (SINGLE-FILE & SYNCED TWO-FILE SUPPORT)
  // =========================================================================
  function updateDiffFooterControls() {
    const ctx = state.diffContext;
    if (!ctx) return;

    const isGdocsPull = ctx.direction === "gdocs_pull";
    const saveHtml = Boolean(ctx.html && ctx.html.available && ctx.html.changed);
    const saveMd = Boolean(ctx.markdown && ctx.markdown.available && ctx.markdown.changed);
    const pushGdocs = Boolean(
      !isGdocsPull && saveMd && ctx.markdown.gdocs && ctx.markdown.gdocs.linked && ctx.markdown.gdocs.cli_available
    );

    if (isGdocsPull) {
      if (saveHtml && saveMd) {
        els.diffSaveSummary.textContent = "Updates HTML and syncs local Markdown together";
      } else if (saveHtml) {
        els.diffSaveSummary.textContent = "Updates HTML lesson";
      } else if (saveMd) {
        els.diffSaveSummary.textContent = "Syncs local Markdown to match Google Doc";
      } else {
        els.diffSaveSummary.textContent = "";
      }
    } else if (saveHtml && saveMd && pushGdocs) {
      els.diffSaveSummary.textContent = "Saves HTML, Markdown, and Google Doc together";
    } else if (saveHtml && saveMd) {
      els.diffSaveSummary.textContent = "Saves HTML and Markdown together";
    } else if (saveMd && pushGdocs) {
      els.diffSaveSummary.textContent = "Saves Markdown and syncs Google Doc";
    } else if (saveHtml) {
      els.diffSaveSummary.textContent = "Saves HTML page";
    } else if (saveMd) {
      els.diffSaveSummary.textContent = "Saves Markdown file";
    } else {
      els.diffSaveSummary.textContent = "";
    }

    if (ctx.saving) {
      els.diffConfirmBtn.textContent = isGdocsPull
        ? "Applying & syncing..."
        : pushGdocs
          ? "Saving & syncing..."
          : "Saving...";
      els.diffConfirmBtn.disabled = true;
      return;
    }

    els.diffConfirmBtn.disabled = !saveHtml && !saveMd;
    if (isGdocsPull) {
      if (saveHtml && saveMd) {
        els.diffConfirmBtn.textContent = "Apply to HTML & sync local Markdown";
      } else if (saveHtml) {
        els.diffConfirmBtn.textContent = "Apply to HTML";
      } else if (saveMd) {
        els.diffConfirmBtn.textContent = "Sync local Markdown";
      } else {
        els.diffConfirmBtn.textContent = "Nothing to update";
      }
    } else if (saveHtml && saveMd && pushGdocs) {
      els.diffConfirmBtn.textContent = "Save HTML, Markdown & sync Doc";
    } else if (saveHtml && saveMd) {
      els.diffConfirmBtn.textContent = "Save HTML & Markdown";
    } else if (saveMd && pushGdocs) {
      els.diffConfirmBtn.textContent = "Save & sync to Google Doc";
    } else if (saveHtml) {
      els.diffConfirmBtn.textContent = "Save HTML";
    } else if (saveMd) {
      els.diffConfirmBtn.textContent = "Save Markdown";
    } else {
      els.diffConfirmBtn.textContent = "Nothing to save";
    }
  }

  function renderActiveDiffTab() {
    const ctx = state.diffContext;
    if (!ctx) return;
    const target = ctx.activeTab === "html" ? ctx.html : ctx.markdown;
    if (!target) return;

    els.diffFileTabs.querySelectorAll(".diff-tab-btn").forEach((btn) => {
      const isAct = btn.dataset.diffTab === ctx.activeTab;
      btn.classList.toggle("is-active", isAct);
      btn.setAttribute("aria-selected", String(isAct));
    });

    if (ctx.activeTab === "markdown" && target.gdocs && target.gdocs.linked) {
      els.diffModalSubtitle.textContent = `${target.filename} · Linked to Google Doc tab "${target.gdocs.tab_label || target.filename}"`;
    } else if (ctx.activeTab === "html") {
      els.diffModalSubtitle.textContent = `${target.filename} · Course HTML page`;
    } else {
      els.diffModalSubtitle.textContent = `${target.filename} · Local Markdown file`;
    }

    const diff = renderDiffInto(els.diffModalBody, target.original, target.modified);
    els.diffModalStats.innerHTML = "";
    const addPill = document.createElement("span");
    addPill.className = "diff-stat-add";
    addPill.textContent = `+${diff.added}`;
    const delPill = document.createElement("span");
    delPill.className = "diff-stat-del";
    delPill.textContent = `-${diff.removed}`;
    els.diffModalStats.appendChild(addPill);
    els.diffModalStats.appendChild(delPill);

    // Show unmatched/skipped callout if any edits could not be mirrored automatically
    const unmatched = Array.isArray(target.unmatched) ? target.unmatched : [];
    els.diffMatchNotes.innerHTML = "";
    if (unmatched.length > 0) {
      els.diffMatchNotes.classList.remove("hidden");
      const heading = document.createElement("div");
      heading.className = "diff-match-note-row";
      const msg = document.createElement("span");
      msg.textContent =
        `${unmatched.length} change${unmatched.length === 1 ? "" : "s"} could not be mirrored automatically into ${target.filename} (skipped safely):`;
      heading.appendChild(msg);
      els.diffMatchNotes.appendChild(heading);

      unmatched.slice(0, 4).forEach((u) => {
        const row = document.createElement("div");
        row.className = "diff-match-note-row";
        const txt = document.createElement("span");
        txt.textContent = `• ${u.label || "Change"}: ${u.reason || "Needs manual review"}`;
        row.appendChild(txt);

        if (u.old_preview || u.new_preview) {
          const queueBtn = document.createElement("button");
          queueBtn.type = "button";
          queueBtn.className = "btn-inline";
          queueBtn.textContent = "Add to Review Queue";
          queueBtn.addEventListener("click", async () => {
            await addReviewItemFromComposer({
              sectionHeading: u.label || "",
              quotedText: u.old_preview || "",
              targetSummary: target.filename,
              category: "content",
              note: u.new_preview
                ? `Mirror wording update in ${target.filename}: "${u.new_preview}"`
                : `Review change in ${target.filename}: ${u.reason || ""}`,
            });
            queueBtn.disabled = true;
            queueBtn.textContent = "Added to queue";
          });
          row.appendChild(queueBtn);
        }
        els.diffMatchNotes.appendChild(row);
      });
    } else {
      els.diffMatchNotes.classList.add("hidden");
    }
  }

  function showUnifiedDiffModal(ctx) {
    state.diffContext = ctx;
    els.diffModalTitle.textContent =
      ctx.direction === "gdocs_pull"
        ? "Review Google Doc edits before saving"
        : ctx.direction === "blueprint_apply"
          ? `Accept Blueprint change: ${ctx.blueprintProposalTitle || "Review diff"}`
          : "Review changes before saving";

    const hasHtmlTab = Boolean(ctx.html && ctx.html.available);
    const hasMdTab = Boolean(ctx.markdown && ctx.markdown.available);
    const showTabs = hasHtmlTab && hasMdTab;

    els.diffFileTabs.innerHTML = "";
    els.diffFileTabs.classList.toggle("hidden", !showTabs);

    if (showTabs) {
      const tabOrder =
        ctx.direction === "html_inline" || ctx.direction === "component_swap" || ctx.direction === "blueprint_apply"
          ? ["html", "markdown"]
          : ["markdown", "html"];
      tabOrder.forEach((tabKey) => {
        const entry = tabKey === "html" ? ctx.html : ctx.markdown;
        const diffSummary = buildDiffHunks(entry.original, entry.modified, 1);
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "diff-tab-btn";
        btn.dataset.diffTab = tabKey;
        btn.setAttribute("role", "tab");

        const titleSpan = document.createElement("span");
        titleSpan.textContent =
          tabKey === "html"
            ? `HTML (${entry.filename})`
            : entry.gdocs && entry.gdocs.linked
              ? `Markdown + Google Doc (${entry.filename})`
              : `Markdown (${entry.filename})`;

        const countsSpan = document.createElement("span");
        countsSpan.className = "diff-tab-counts";
        countsSpan.textContent = entry.changed
          ? `+${diffSummary.added} / -${diffSummary.removed}`
          : "No matches";

        btn.appendChild(titleSpan);
        btn.appendChild(countsSpan);
        btn.addEventListener("click", () => {
          ctx.activeTab = tabKey;
          renderActiveDiffTab();
        });
        els.diffFileTabs.appendChild(btn);
      });
    }

    els.diffModalError.classList.add("hidden");
    els.diffModalError.textContent = "";
    els.diffCancelBtn.disabled = false;

    renderActiveDiffTab();
    updateDiffFooterControls();
    els.diffModal.classList.remove("hidden");
    els.diffConfirmBtn.focus();
  }

  async function openQuickEditDiffModal() {
    closeQuickEditLinkPopover({ restoreFocus: false });
    if (quickEditSession.activeEl) {
      commitEditableEl(quickEditSession.activeEl);
    } else {
      try {
        const iframeDoc = els.pageFrame.contentDocument;
        if (iframeDoc && iframeDoc.activeElement && iframeDoc.activeElement.getAttribute("contenteditable") === "true") {
          iframeDoc.activeElement.blur();
        }
      } catch (_) {}
    }

    if (state.inlineEdits.size === 0) {
      showToast("No Quick Edit changes to save");
      return;
    }
    const course = getCourse(state.currentCourseCode);
    if (!course || !state.currentFilename) return;
    const currentPage = course.pages.find((p) => p.filename === state.currentFilename);
    const matchedMd = (currentPage && currentPage.markdown_file) || "";

    const edits = Array.from(state.inlineEdits.values()).map((e) => ({
      id: e.id,
      old_text: e.oldText,
      new_text: e.newText,
      old_html: e.originalHtml,
      new_html: e.newHtml,
      formatting_changed: Boolean(e.formattingChanged),
      section_heading: e.sectionHeading,
      tag_name: e.tagName,
    }));

    els.quickEditSaveBtn.disabled = true;
    els.quickEditSaveBtn.textContent = "Preparing diff...";
    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(course.code)}/propose-sync-edits`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: "html_inline",
          html_file: state.currentFilename,
          markdown_file: matchedMd,
          edits,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

      const htmlEntry = data.html && data.html.available ? {
        ...data.html,
        modified: data.html.proposed,
      } : null;
      const mdEntry = data.markdown && data.markdown.available ? {
        ...data.markdown,
        modified: data.markdown.proposed,
      } : null;

      showUnifiedDiffModal({
        direction: "html_inline",
        courseCode: course.code,
        activeTab: "html",
        html: htmlEntry,
        markdown: mdEntry,
        saving: false,
      });
    } catch (err) {
      showToast(`Could not prepare synced diff (${err.message})`);
    } finally {
      els.quickEditSaveBtn.textContent = "Review diff & save";
      updateQuickEditUi();
    }
  }

  async function openDiffModal() {
    if (!state.htmlData || !hasUnsavedHtml()) {
      showToast("No unsaved HTML changes");
      return;
    }
    showUnifiedDiffModal({
      direction: "single",
      courseCode: state.htmlData.course_code,
      activeTab: "html",
      html: {
        available: true,
        filename: state.htmlData.filename,
        label: state.htmlData.label,
        sha256: state.htmlData.sha256 || "",
        original: state.htmlData.content || "",
        modified: state.htmlDraft,
        changed: true,
        matched: [],
        unmatched: [],
      },
      markdown: null,
      saving: false,
    });
  }

  function closeDiffModal() {
    if (state.diffContext && state.diffContext.saving) return;
    state.diffContext = null;
    els.diffModal.classList.add("hidden");
  }

  async function executeSaveFromDiff({ force = false } = {}) {
    const ctx = state.diffContext;
    if (!ctx || ctx.saving) return;

    const wantHtml = Boolean(ctx.html && ctx.html.available && ctx.html.changed);
    const wantMd = Boolean(ctx.markdown && ctx.markdown.available && ctx.markdown.changed);
    const wantGdocs = Boolean(
      ctx.direction !== "gdocs_pull" &&
        wantMd &&
        ctx.markdown.gdocs &&
        ctx.markdown.gdocs.linked &&
        ctx.markdown.gdocs.cli_available
    );
    if (!wantHtml && !wantMd) return;

    ctx.saving = true;
    const willTouchGdocs = wantGdocs || (wantMd && ctx.direction === "gdocs_pull");
    if (willTouchGdocs) {
      state.gdocsSyncing = true;
      renderNotificationBell();
    }
    els.diffModalError.classList.add("hidden");
    els.diffCancelBtn.disabled = true;
    updateDiffFooterControls();

    const savedParts = [];
    let courseMapSyncNote = "";
    let gdocsConflictSync = null;
    let gdocsConflictMdFile = "";
    let gdocsPushResult = null;
    let gdocsPushFailed = false;

    try {
      // 1. Save HTML if selected
      if (wantHtml) {
        const res = await fetch(`/api/courses/${encodeURIComponent(ctx.courseCode)}/html`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            file: ctx.html.filename,
            content: ctx.html.modified,
            expected_sha256: ctx.html.sha256,
            force,
          }),
        });
        const payload = await res.json();
        if (res.status === 409 && payload.code === "disk_conflict") {
          ctx.saving = false;
          closeDiffModal();
          openConflictModal({
            kind: "disk",
            fileKind: "html",
            courseCode: ctx.courseCode,
            filename: ctx.html.filename,
            diskData: payload,
            localDraft: ctx.html.modified,
            syncGdocs: false,
          });
          return;
        }
        if (!res.ok) throw new Error(payload.error || `HTML save HTTP ${res.status}`);

        if (payload.file && ctx.html.filename === state.currentFilename) {
          state.htmlData = payload.file;
          state.htmlDraft = payload.file.content || "";
          els.htmlEditor.value = state.htmlDraft;
          updateHtmlMetaBar(payload.file);
          updateHtmlDirtyUi();
        }
        savedParts.push("HTML");

        const cmSync = payload.course_map_sync;
        if (cmSync && cmSync.updated) {
          state.courseMap.draft = null;
          savedParts.push("Course Map");
          const names = (cmSync.changed_fields || []).map((c) => c.label).slice(0, 3);
          if (names.length > 0) {
            courseMapSyncNote = ` (${names.join(", ")}${cmSync.changed_fields.length > 3 ? "…" : ""})`;
          }
        } else if (cmSync && cmSync.checked && cmSync.ok === false && cmSync.error) {
          courseMapSyncNote = " — Course Map sync failed; retry from Course map";
        }
      }

      // 2. Save Markdown (+ optional Google Docs push, or pull remote for gdocs_pull) if selected
      if (wantMd && ctx.direction === "gdocs_pull") {
        const res = await fetch(`/api/courses/${encodeURIComponent(ctx.courseCode)}/markdown/sync`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            file: ctx.markdown.filename,
            prefer: "remote",
          }),
        });
        const payload = await res.json();
        if (!res.ok) throw new Error(payload.error || `Google Doc sync HTTP ${res.status}`);
        if (payload.file) {
          const course = getCourse(ctx.courseCode);
          const currentPage = course ? course.pages.find((p) => p.filename === state.currentFilename) : null;
          const isMatched = Boolean(currentPage && currentPage.markdown_file === ctx.markdown.filename);
          if (!state.markdownData || state.markdownData.filename === ctx.markdown.filename) {
            applyMarkdownPayload(payload.file, { isMatched, scrollTop: false });
          }
        }
        const sync = payload.sync || {};
        if (sync.ok) {
          exitGdocsVisualReview({ rerenderMarkdown: false });
          state.mdSyncState = { kind: "synced", text: "Google Doc synced", sync };
          if (payload.file) {
            const course = getCourse(ctx.courseCode);
            const currentPage = course ? course.pages.find((p) => p.filename === state.currentFilename) : null;
            const isMatched = Boolean(currentPage && currentPage.markdown_file === ctx.markdown.filename);
            if (!state.markdownData || state.markdownData.filename === ctx.markdown.filename) {
              applyMarkdownPayload(payload.file, { isMatched, scrollTop: false });
            }
          }
          state.gdocsCheck = {
            courseCode: ctx.courseCode,
            mdFile: ctx.markdown.filename,
            htmlFile: state.currentFilename || "",
            result: { ok: true, linked: true, has_remote_changes: false, checked_at: new Date().toISOString() },
          };
          renderMdSyncUi();
          renderGdocsRemoteBanner();
          savedParts.push("local Markdown");
        } else {
          gdocsConflictSync = sync;
          gdocsConflictMdFile = ctx.markdown.filename;
        }
      } else if (wantMd) {
        const res = await fetch(`/api/courses/${encodeURIComponent(ctx.courseCode)}/markdown`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            file: ctx.markdown.filename,
            content: ctx.markdown.modified,
            expected_sha256: ctx.markdown.sha256,
            sync_gdocs: wantGdocs,
            force,
          }),
        });
        const payload = await res.json();
        if (res.status === 409 && payload.code === "disk_conflict") {
          ctx.saving = false;
          closeDiffModal();
          openConflictModal({
            kind: "disk",
            fileKind: "markdown",
            courseCode: ctx.courseCode,
            filename: ctx.markdown.filename,
            diskData: payload,
            localDraft: ctx.markdown.modified,
            syncGdocs: wantGdocs,
          });
          return;
        }
        if (!res.ok) throw new Error(payload.error || `Markdown save HTTP ${res.status}`);

        if (payload.file) {
          const course = getCourse(ctx.courseCode);
          const currentPage = course ? course.pages.find((p) => p.filename === state.currentFilename) : null;
          const isMatched = Boolean(currentPage && currentPage.markdown_file === ctx.markdown.filename);
          if (!state.markdownData || state.markdownData.filename === ctx.markdown.filename) {
            applyMarkdownPayload(payload.file, { isMatched, scrollTop: false });
          }
        }
        savedParts.push("Markdown");

        const sync = payload.sync;
        if (sync) {
          const docUrl = sync.doc_url || (ctx.markdown.gdocs && ctx.markdown.gdocs.doc_url) || "";
          const tabLabel = sync.tab_label || (ctx.markdown.gdocs && ctx.markdown.gdocs.tab_label) || "";
          const targetHtmlName = (ctx.html && ctx.html.filename) || state.currentFilename || "";
          if (sync.ok) {
            state.viewerSyncError = null;
            if (sync.written) {
              state.mdSyncState = { kind: "synced", text: "Google Doc synced", sync };
              savedParts.push("Google Doc");
              gdocsPushResult = { kind: "written", mode: sync.mode || "", docUrl, tabLabel };
            } else {
              state.mdSyncState = { kind: "synced", text: "Google Doc up to date", sync };
              gdocsPushResult = {
                kind: sync.status === "pulled" ? "pulled" : "unchanged",
                mode: sync.mode || "",
                docUrl,
                tabLabel,
              };
            }
            state.gdocsCheck = {
              courseCode: ctx.courseCode,
              mdFile: ctx.markdown.filename,
              htmlFile: targetHtmlName,
              result: {
                ok: true,
                linked: true,
                has_remote_changes: false,
                has_direct_edits: false,
                has_pending_suggestions: false,
                remote_changes_count: 0,
                conflicts_count: 0,
                pending_suggestions_count: 0,
                mode: sync.mode || "",
                missing_baseline: false,
                last_push_status: sync.status || "",
                last_push_written: Boolean(sync.written),
                last_push_mode: sync.mode || "",
                tab_label: tabLabel,
                doc_url: docUrl,
                checked_at: new Date().toISOString(),
              },
            };
            state.lastGdocsCheckAt = Date.now();
            renderMdSyncUi();
            renderViewerSyncErrorBanner();
            renderNotificationBell();
          } else if (
            sync.status === "conflict" ||
            sync.status === "orphan_risk" ||
            sync.status === "pending_suggestions"
          ) {
            state.viewerSyncError = null;
            state.mdSyncState = { kind: "warning", text: "Sync conflict", sync };
            renderMdSyncUi();
            renderViewerSyncErrorBanner();
            gdocsConflictSync = sync;
            gdocsConflictMdFile = ctx.markdown.filename;
          } else {
            const reason = (sync.raw_error || sync.summary || "").trim();
            const errMsg = reason
              ? `Saved locally, but Google Docs sync failed: ${reason}`
              : "Saved locally, but Google Docs sync failed.";
            state.mdSyncState = {
              kind: "error",
              text: "Sync failed",
              bannerText: errMsg,
              sync,
            };
            state.viewerSyncError = {
              courseCode: ctx.courseCode,
              mdFile: ctx.markdown.filename,
              htmlFile: targetHtmlName,
              message: errMsg,
              reason,
              docUrl,
              tabLabel,
              sync,
            };
            state.gdocsCheck = {
              courseCode: ctx.courseCode,
              mdFile: ctx.markdown.filename,
              htmlFile: targetHtmlName,
              result: {
                ok: false,
                linked: true,
                has_remote_changes: false,
                push_failed: true,
                error: reason || "Google Docs sync failed.",
                tab_label: tabLabel,
                doc_url: docUrl,
                checked_at: new Date().toISOString(),
              },
            };
            state.lastGdocsCheckAt = Date.now();
            gdocsPushFailed = true;
            renderMdSyncUi();
            renderViewerSyncErrorBanner();
            renderNotificationBell();
          }
        }
      }

      const courseCodeSaved = ctx.courseCode;
      const htmlFilenameSaved = wantHtml && ctx.html ? ctx.html.filename : "";
      const bpProposalId = ctx.direction === "blueprint_apply" ? ctx.blueprintProposalId : "";

      ctx.saving = false;
      closeDiffModal();

      if (wantHtml) {
        state.inlineEdits.clear();
        updateQuickEditUi();
        if (state.swapSession) {
          clearSwapSession({ restoreDom: false });
          state.swapPickMode = false;
          updateSwapControlsUi();
        }
        await fetchCourses({ silent: true });
        if (!state.blueprint.open) {
          renderViewerChrome();
        }
        if (state.htmlEditOpen && htmlFilenameSaved === state.currentFilename) {
          await setHtmlEditOpen(false, { announce: false });
        }
        if (!state.blueprint.open && htmlFilenameSaved && htmlFilenameSaved === state.currentFilename) {
          els.frameLoadingBar.classList.remove("hidden");
          const savedCourse = getCourse(courseCodeSaved) || { code: courseCodeSaved };
          els.pageFrame.src = `${getPageUrl(savedCourse, htmlFilenameSaved)}?t=${Date.now()}`;
        }
      }

      if (bpProposalId && !gdocsConflictSync) {
        await recordBlueprintDecision(courseCodeSaved, bpProposalId, "accepted", { silent: true });
      }

      if (gdocsConflictSync) {
        openConflictModal({
          kind: "gdocs",
          fileKind: "markdown",
          courseCode: courseCodeSaved,
          filename: gdocsConflictMdFile,
          sync: gdocsConflictSync,
          savedLocally: true,
        });
      } else if (gdocsPushFailed) {
        showToast(
          `Saved ${savedParts.join(" + ")} locally — Google Docs sync failed (see banner)`,
          { duration: 5000, dismissible: true }
        );
      } else if (gdocsPushResult && gdocsPushResult.kind === "written") {
        const modeSuffix = gdocsPushResult.mode === "overwrite" ? " · overwrite mode" : "";
        showToast(
          `Saved ${savedParts.join(" + ")}${courseMapSyncNote} — refresh any open Docs tab to view${modeSuffix}`,
          {
            duration: 6000,
            actionLabel: gdocsPushResult.docUrl ? "Open Doc ↗" : "",
            actionHref: gdocsPushResult.docUrl,
            dismissible: true,
          }
        );
      } else if (gdocsPushResult && gdocsPushResult.kind === "unchanged") {
        showToast(
          `Saved ${savedParts.join(" + ")}${courseMapSyncNote} · Google Doc already up to date`,
          {
            duration: 6000,
            actionLabel: gdocsPushResult.docUrl ? "Open Doc ↗" : "",
            actionHref: gdocsPushResult.docUrl,
            dismissible: true,
          }
        );
      } else if (savedParts.length > 0) {
        showToast(`Saved ${savedParts.join(" + ")}${courseMapSyncNote}`);
      }
    } catch (err) {
      ctx.saving = false;
      els.diffModalError.textContent = `Could not save: ${err.message}`;
      els.diffModalError.classList.remove("hidden");
      els.diffCancelBtn.disabled = false;
      updateDiffFooterControls();
    } finally {
      if (willTouchGdocs) {
        state.gdocsSyncing = false;
        renderNotificationBell();
        renderViewerSyncErrorBanner();
      }
    }
  }

  // =========================================================================
  // SYNC / DISK CONFLICT MODAL
  // =========================================================================
  function openConflictModal(ctx) {
    state.conflictContext = { ...ctx, resolving: false };
    els.conflictModalError.classList.add("hidden");
    els.conflictModalError.textContent = "";
    els.conflictModalBody.innerHTML = "";
    els.conflictModalActions.innerHTML = "";

    const gdocsUrl =
      state.markdownData && state.markdownData.gdocs ? state.markdownData.gdocs.doc_url : "";

    if (ctx.kind === "disk") {
      els.conflictModalTitle.textContent = "File changed on disk";
      els.conflictModalSubtitle.textContent = `${ctx.filename} was modified outside CLS ID Hub.`;

      const notice = document.createElement("p");
      notice.className = "conflict-notice";
      notice.textContent =
        "To avoid overwriting external edits, choose whether to reload the latest file from disk or save your version from the editor.";
      els.conflictModalBody.appendChild(notice);

      const diffBox = document.createElement("div");
      diffBox.className = "conflict-item";
      const hdr = document.createElement("div");
      hdr.className = "conflict-item-header";
      hdr.textContent = "Differences between file on disk and your editor";
      diffBox.appendChild(hdr);
      const diffBody = document.createElement("div");
      renderDiffInto(diffBody, ctx.diskData.disk_content || "", ctx.localDraft || "");
      diffBox.appendChild(diffBody);
      els.conflictModalBody.appendChild(diffBox);

      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "btn btn-outlined btn-compact";
      closeBtn.textContent = "Cancel";
      closeBtn.addEventListener("click", closeConflictModal);

      const reloadBtn = document.createElement("button");
      reloadBtn.type = "button";
      reloadBtn.className = "btn btn-outlined btn-compact";
      reloadBtn.textContent = "Reload disk version";
      reloadBtn.addEventListener("click", async () => {
        closeConflictModal();
        const course = getCourse(ctx.courseCode);
        if (ctx.fileKind === "markdown" && course) {
          await loadMarkdownFile(course, ctx.filename, { scrollTop: false });
        } else {
          await loadHtmlSource(ctx.courseCode, ctx.filename, { forceReload: true });
        }
        showToast("Reloaded latest file from disk");
      });

      const overwriteBtn = document.createElement("button");
      overwriteBtn.type = "button";
      overwriteBtn.className = "btn btn-filled btn-compact";
      overwriteBtn.textContent = "Overwrite with my edits";
      overwriteBtn.addEventListener("click", async () => {
        await resolveDiskConflictOverwrite();
      });

      els.conflictModalActions.appendChild(closeBtn);
      els.conflictModalActions.appendChild(reloadBtn);
      els.conflictModalActions.appendChild(overwriteBtn);
    } else {
      const sync = ctx.sync || {};
      if (sync.status === "orphan_risk") {
        els.conflictModalTitle.textContent = "Sync paused: open Google Doc comments";
        els.conflictModalSubtitle.textContent = ctx.filename;

        const notice = document.createElement("p");
        notice.className = "conflict-notice";
        notice.textContent =
          (ctx.savedLocally ? "Your edits were saved locally, but pushing to Google Docs was paused. " : "") +
          "Pushing these edits would detach one or more open comments in Google Docs. Resolve or reply to those comments in Google Docs first, then click Sync Doc.";
        els.conflictModalBody.appendChild(notice);

        (sync.orphan_risk || []).forEach((item, idx) => {
          const card = document.createElement("div");
          card.className = "conflict-item";
          const hdr = document.createElement("div");
          hdr.className = "conflict-item-header";
          hdr.textContent = item.heading ? `Comment near "${item.heading}"` : `Open comment ${idx + 1}`;
          card.appendChild(hdr);
          const inner = document.createElement("div");
          inner.className = "conflict-col";
          if (item.author) {
            const p = document.createElement("p");
            p.className = "conflict-meta-row";
            p.innerHTML = `<strong>Author:</strong> ${escapeHtml(String(item.author))}`;
            inner.appendChild(p);
          }
          if (item.quote) {
            const p = document.createElement("p");
            p.className = "conflict-meta-row";
            p.innerHTML = `<strong>Quoted text:</strong> ${escapeHtml(String(item.quote))}`;
            inner.appendChild(p);
          }
          if (item.content) {
            const p = document.createElement("p");
            p.className = "conflict-meta-row";
            p.innerHTML = `<strong>Comment:</strong> ${escapeHtml(String(item.content))}`;
            inner.appendChild(p);
          }
          card.appendChild(inner);
          els.conflictModalBody.appendChild(card);
        });

        if (gdocsUrl) {
          const openLink = document.createElement("a");
          openLink.className = "btn btn-outlined btn-compact";
          openLink.href = gdocsUrl;
          openLink.target = "_blank";
          openLink.rel = "noopener";
          openLink.textContent = "Open Google Doc ↗";
          els.conflictModalActions.appendChild(openLink);
        }
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "btn btn-filled btn-compact";
        closeBtn.textContent = "Close";
        closeBtn.addEventListener("click", closeConflictModal);
        els.conflictModalActions.appendChild(closeBtn);
      } else if (sync.status === "pending_suggestions") {
        els.conflictModalTitle.textContent = "Sync paused: pending suggestions in Google Doc";
        els.conflictModalSubtitle.textContent = ctx.filename;

        const notice = document.createElement("p");
        notice.className = "conflict-notice";
        notice.textContent =
          (ctx.savedLocally ? "Your edits were saved locally, but pushing to Google Docs was paused. " : "") +
          "Accept or reject the pending suggestions in Google Docs below, then click Sync Doc again.";
        els.conflictModalBody.appendChild(notice);

        (sync.pending_suggestions || []).forEach((item, idx) => {
          const card = document.createElement("div");
          card.className = "conflict-item";
          const hdr = document.createElement("div");
          hdr.className = "conflict-item-header";
          hdr.textContent = `Block with pending suggestion ${idx + 1}`;
          card.appendChild(hdr);
          const inner = document.createElement("div");
          inner.className = "conflict-col";
          const pre = document.createElement("pre");
          pre.className = "conflict-pre";
          pre.textContent = item.text || "(Suggestion text unavailable)";
          inner.appendChild(pre);
          card.appendChild(inner);
          els.conflictModalBody.appendChild(card);
        });

        if (gdocsUrl) {
          const openLink = document.createElement("a");
          openLink.className = "btn btn-outlined btn-compact";
          openLink.href = gdocsUrl;
          openLink.target = "_blank";
          openLink.rel = "noopener";
          openLink.textContent = "Open Google Doc ↗";
          els.conflictModalActions.appendChild(openLink);
        }
        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "btn btn-filled btn-compact";
        closeBtn.textContent = "Close";
        closeBtn.addEventListener("click", closeConflictModal);
        els.conflictModalActions.appendChild(closeBtn);
      } else {
        els.conflictModalTitle.textContent = "Google Docs sync conflict";
        els.conflictModalSubtitle.textContent = `${ctx.filename} has conflicting changes in both your local file and Google Docs.`;

        const notice = document.createElement("p");
        notice.className = "conflict-notice";
        notice.textContent =
          (ctx.savedLocally ? "Your edits were saved safely to the local file. " : "") +
          "Nothing was overwritten in Google Docs. Review the differences below and choose which side to keep, or close to merge manually.";
        els.conflictModalBody.appendChild(notice);

        const conflicts = Array.isArray(sync.conflicts) ? sync.conflicts : [];
        if (conflicts.length > 0) {
          conflicts.forEach((c, idx) => {
            const card = document.createElement("div");
            card.className = "conflict-item";
            const hdr = document.createElement("div");
            hdr.className = "conflict-item-header";
            hdr.textContent = c.heading || `Conflict ${idx + 1}`;
            card.appendChild(hdr);

            const cols = document.createElement("div");
            cols.className = "conflict-columns";

            const localCol = document.createElement("div");
            localCol.className = "conflict-col";
            const localLabel = document.createElement("div");
            localLabel.className = "conflict-col-label";
            localLabel.textContent = "Your local file";
            const localPre = document.createElement("pre");
            localPre.className = "conflict-pre";
            localPre.textContent = c.local || "(Empty / deleted locally)";
            localCol.appendChild(localLabel);
            localCol.appendChild(localPre);

            const remoteCol = document.createElement("div");
            remoteCol.className = "conflict-col";
            const remoteLabel = document.createElement("div");
            remoteLabel.className = "conflict-col-label";
            remoteLabel.textContent = "Google Doc version";
            const remotePre = document.createElement("pre");
            remotePre.className = "conflict-pre";
            remotePre.textContent = c.remote || "(Empty / deleted in Google Doc)";
            remoteCol.appendChild(remoteLabel);
            remoteCol.appendChild(remotePre);

            cols.appendChild(localCol);
            cols.appendChild(remoteCol);
            card.appendChild(cols);
            els.conflictModalBody.appendChild(card);
          });
        } else if (sync.raw_error) {
          const card = document.createElement("div");
          card.className = "conflict-item";
          const inner = document.createElement("div");
          inner.className = "conflict-col";
          const pre = document.createElement("pre");
          pre.className = "conflict-pre";
          pre.textContent = sync.raw_error;
          inner.appendChild(pre);
          card.appendChild(inner);
          els.conflictModalBody.appendChild(card);
        }

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "btn btn-outlined btn-compact";
        closeBtn.textContent = "Close and resolve later";
        closeBtn.addEventListener("click", closeConflictModal);

        const keepRemoteBtn = document.createElement("button");
        keepRemoteBtn.type = "button";
        keepRemoteBtn.className = "btn btn-outlined btn-compact";
        keepRemoteBtn.textContent = "Keep Google Doc version";
        keepRemoteBtn.addEventListener("click", () => resolveGdocsConflict("remote"));

        const keepLocalBtn = document.createElement("button");
        keepLocalBtn.type = "button";
        keepLocalBtn.className = "btn btn-filled btn-compact";
        keepLocalBtn.textContent = "Keep my local edits";
        keepLocalBtn.addEventListener("click", () => resolveGdocsConflict("local"));

        els.conflictModalActions.appendChild(closeBtn);
        els.conflictModalActions.appendChild(keepRemoteBtn);
        els.conflictModalActions.appendChild(keepLocalBtn);
      }
    }

    els.conflictModal.classList.remove("hidden");
  }

  function closeConflictModal() {
    if (state.conflictContext && state.conflictContext.resolving) return;
    state.conflictContext = null;
    els.conflictModal.classList.add("hidden");
  }

  async function resolveGdocsConflict(prefer) {
    const ctx = state.conflictContext;
    if (!ctx || ctx.resolving) return;

    if (
      prefer === "remote" &&
      !window.confirm("Keep the Google Doc version and discard your conflicting local edits?")
    ) {
      return;
    }

    ctx.resolving = true;
    els.conflictModalError.classList.add("hidden");
    els.conflictModalActions.querySelectorAll("button").forEach((b) => {
      b.disabled = true;
    });

    try {
      const payload = await syncMarkdownWithGdocs({ mode: "resolve", prefer });
      if (payload && payload.sync && payload.sync.ok) {
        ctx.resolving = false;
        closeConflictModal();
      } else {
        ctx.resolving = false;
        els.conflictModalError.textContent =
          (payload && payload.sync && (payload.sync.raw_error || payload.sync.summary)) ||
          "Could not resolve conflict automatically.";
        els.conflictModalError.classList.remove("hidden");
        els.conflictModalActions.querySelectorAll("button").forEach((b) => {
          b.disabled = false;
        });
      }
    } catch (err) {
      ctx.resolving = false;
      els.conflictModalError.textContent = `Conflict resolution failed: ${err.message}`;
      els.conflictModalError.classList.remove("hidden");
      els.conflictModalActions.querySelectorAll("button").forEach((b) => {
        b.disabled = false;
      });
    }
  }

  async function resolveDiskConflictOverwrite() {
    const ctx = state.conflictContext;
    if (!ctx || ctx.resolving) return;
    ctx.resolving = true;
    els.conflictModalError.classList.add("hidden");
    els.conflictModalActions.querySelectorAll("button").forEach((b) => {
      b.disabled = true;
    });

    try {
      const endpoint =
        ctx.fileKind === "markdown"
          ? `/api/courses/${encodeURIComponent(ctx.courseCode)}/markdown`
          : `/api/courses/${encodeURIComponent(ctx.courseCode)}/html`;
      const body = {
        file: ctx.filename,
        content: ctx.localDraft,
        force: true,
      };
      if (ctx.fileKind === "markdown") {
        body.sync_gdocs = Boolean(ctx.syncGdocs);
      }

      const res = await fetch(endpoint, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload.error || `HTTP ${res.status}`);

      ctx.resolving = false;
      closeConflictModal();

      if (ctx.fileKind === "markdown" && payload.file) {
        const course = getCourse(ctx.courseCode);
        const currentPage = course ? course.pages.find((p) => p.filename === state.currentFilename) : null;
        const isMatched = Boolean(currentPage && currentPage.markdown_file === ctx.filename);
        applyMarkdownPayload(payload.file, { isMatched, scrollTop: false });
        if (payload.sync && !payload.sync.ok && payload.sync.status === "conflict") {
          openConflictModal({
            kind: "gdocs",
            fileKind: "markdown",
            courseCode: ctx.courseCode,
            filename: ctx.filename,
            sync: payload.sync,
            savedLocally: true,
          });
        } else {
          showToast("Saved your edits to disk");
        }
      } else if (ctx.fileKind === "html" && payload.file) {
        state.htmlData = payload.file;
        state.htmlDraft = payload.file.content || "";
        els.htmlEditor.value = state.htmlDraft;
        updateHtmlMetaBar(payload.file);
        updateHtmlDirtyUi();
        await fetchCourses({ silent: true });
        renderViewerChrome();
        await setHtmlEditOpen(false, { announce: false });
        const ctxCourse = getCourse(ctx.courseCode) || { code: ctx.courseCode };
        els.pageFrame.src = `${getPageUrl(ctxCourse, ctx.filename)}?t=${Date.now()}`;
        showToast("Saved HTML and refreshed live preview");
      }
    } catch (err) {
      ctx.resolving = false;
      els.conflictModalError.textContent = `Could not overwrite file: ${err.message}`;
      els.conflictModalError.classList.remove("hidden");
      els.conflictModalActions.querySelectorAll("button").forEach((b) => {
        b.disabled = false;
      });
    }
  }

  // =========================================================================
  // EDITOR HELPERS (FORMATTING TOOLBAR, TAB INDENT, FIND IN EDITOR, REVERT)
  // =========================================================================
  function replaceTextareaRange(textarea, start, end, replacement, selectStart, selectEnd) {
    textarea.focus();
    textarea.setSelectionRange(start, end);
    const inserted =
      typeof document.execCommand === "function" &&
      document.execCommand("insertText", false, replacement);
    if (!inserted) {
      textarea.setRangeText(replacement, start, end, "end");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (typeof selectStart === "number" && typeof selectEnd === "number") {
      textarea.setSelectionRange(selectStart, selectEnd);
    }
  }

  function handleEditorKeydown(e) {
    const ta = els.htmlEditor;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
      e.preventDefault();
      openDiffModal();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
      e.preventDefault();
      const input = els.htmlFindInput;
      const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      if (sel && sel.length <= 80 && !sel.includes("\n")) {
        input.value = sel;
        refreshFindMatches("html", { jump: false });
      }
      input.focus();
      input.select();
      return;
    }
    if (e.key === "Tab" && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const start = ta.selectionStart;
      const end = ta.selectionEnd;
      replaceTextareaRange(ta, start, end, "  ", start + 2, start + 2);
    }
  }

  function refreshFindMatches(kind, { jump = false } = {}) {
    const ta = els.htmlEditor;
    const input = els.htmlFindInput;
    const countEl = els.htmlFindCount;
    const prevBtn = els.htmlFindPrev;
    const nextBtn = els.htmlFindNext;

    const query = input.value;
    const fs = state.findState.html;
    fs.query = query;
    fs.matches = [];
    fs.index = -1;

    if (!query) {
      countEl.textContent = "";
      prevBtn.disabled = true;
      nextBtn.disabled = true;
      return;
    }

    const hay = ta.value.toLowerCase();
    const needle = query.toLowerCase();
    let pos = 0;
    while (pos <= hay.length - needle.length) {
      const idx = hay.indexOf(needle, pos);
      if (idx === -1) break;
      fs.matches.push(idx);
      pos = idx + Math.max(1, needle.length);
      if (fs.matches.length >= 2000) break;
    }

    if (fs.matches.length === 0) {
      countEl.textContent = "0";
      prevBtn.disabled = true;
      nextBtn.disabled = true;
      return;
    }

    prevBtn.disabled = false;
    nextBtn.disabled = false;
    if (jump) {
      fs.index = 0;
      jumpToFindMatch(kind, 0, { focusEditor: false });
    } else {
      countEl.textContent = `${fs.matches.length}`;
    }
  }

  function jumpToFindMatch(kind, delta, { focusEditor = true } = {}) {
    const ta = els.htmlEditor;
    const countEl = els.htmlFindCount;
    const fs = state.findState.html;
    if (fs.matches.length === 0) return;

    if (fs.index === -1) {
      fs.index = delta >= 0 ? 0 : fs.matches.length - 1;
    } else {
      fs.index = (fs.index + delta + fs.matches.length) % fs.matches.length;
    }

    const start = fs.matches[fs.index];
    const end = start + fs.query.length;
    countEl.textContent = `${fs.index + 1}/${fs.matches.length}`;

    const before = ta.value.slice(0, start);
    const lineIdx = before.split("\n").length - 1;
    const computedLineHeight = parseFloat(window.getComputedStyle(ta).lineHeight) || 22;
    const targetScroll = Math.max(0, (lineIdx - 4) * computedLineHeight);

    if (focusEditor) {
      ta.focus();
    }
    ta.setSelectionRange(start, end);
    ta.scrollTop = targetScroll;
  }

  function revertHtmlEdits() {
    if (!state.htmlData || !hasUnsavedHtml()) return;
    if (!window.confirm(`Revert all unsaved edits in ${state.htmlData.filename}?`)) return;
    state.htmlDraft = state.htmlData.content || "";
    els.htmlEditor.value = state.htmlDraft;
    updateHtmlDirtyUi();
    refreshFindMatches("html", { jump: false });
    showToast("Reverted unsaved HTML edits");
  }

  /* ==================== GITHUB ORIGINAL HTML SPLIT & SMART SYNC SCROLL ==================== */
  function detachGitScrollSync() {
    const gc = state.gitCompare;
    if (gc.rafId) {
      window.cancelAnimationFrame(gc.rafId);
      gc.rafId = 0;
    }
    while (gc.detachFns.length > 0) {
      const fn = gc.detachFns.pop();
      try {
        fn();
      } catch (_) {}
    }
    gc.anchors = [];
  }

  function extractFrameHeadings(win) {
    try {
      const doc = win.document;
      if (!doc || !doc.body) return [];
      const seen = new Set();
      const raw = doc.querySelectorAll("main h1, main h2, main h3, .lesson-title, .section-title, h1, h2, h3");
      const out = [];
      raw.forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;
        const y = Math.max(0, Math.round(rect.top + win.scrollY));
        const norm = (el.textContent || "")
          .toLowerCase()
          .replace(/\s+/g, " ")
          .replace(/[^a-z0-9\s]/g, "")
          .trim();
        if (!norm) return;
        out.push({ y, norm });
      });
      out.sort((a, b) => a.y - b.y);
      return out;
    } catch (_) {
      return [];
    }
  }

  function recomputeGitScrollAnchors() {
    const gc = state.gitCompare;
    gc.anchors = [];
    if (!state.splitOpen || getEffectiveSplitLeftMode(getCourse(state.currentCourseCode)) !== "github") return;
    if (!els.gitOriginalFrame || !els.pageFrame) return;
    try {
      const leftWin = els.gitOriginalFrame.contentWindow;
      const rightWin = els.pageFrame.contentWindow;
      if (!leftWin || !rightWin || !leftWin.document || !rightWin.document) return;
      const maxL = Math.max(0, leftWin.document.documentElement.scrollHeight - leftWin.innerHeight);
      const maxR = Math.max(0, rightWin.document.documentElement.scrollHeight - rightWin.innerHeight);
      if (maxL <= 0 && maxR <= 0) return;

      const headsL = extractFrameHeadings(leftWin);
      const headsR = extractFrameHeadings(rightWin);
      const pairs = [[0, 0]];
      let rStart = 0;
      let prevL = 0;
      let prevR = 0;

      for (let i = 0; i < headsL.length; i += 1) {
        const hl = headsL[i];
        const prefL = hl.norm.slice(0, 28);
        let matchIdx = -1;
        for (let j = rStart; j < headsR.length; j += 1) {
          const hr = headsR[j];
          if (hr.norm === hl.norm || (prefL.length >= 10 && hr.norm.startsWith(prefL))) {
            matchIdx = j;
            break;
          }
        }
        if (matchIdx >= 0) {
          const yL = Math.min(maxL, hl.y);
          const yR = Math.min(maxR, headsR[matchIdx].y);
          if (yL > prevL + 12 && yR > prevR + 12 && yL < maxL - 12 && yR < maxR - 12) {
            pairs.push([yL, yR]);
            prevL = yL;
            prevR = yR;
          }
          rStart = matchIdx + 1;
        }
      }
      pairs.push([maxL, maxR]);
      gc.anchors = pairs;
    } catch (_) {
      gc.anchors = [];
    }
  }

  function mapAnchoredScroll(srcY, anchors, reverse = false) {
    if (!anchors || anchors.length < 2) return srcY;
    const srcIdx = reverse ? 1 : 0;
    const dstIdx = reverse ? 0 : 1;
    const last = anchors[anchors.length - 1];
    if (srcY <= 0) return 0;
    if (srcY >= last[srcIdx]) return last[dstIdx];

    for (let i = 0; i < anchors.length - 1; i += 1) {
      const a0 = anchors[i][srcIdx];
      const a1 = anchors[i + 1][srcIdx];
      if (srcY >= a0 && srcY <= a1) {
        const span = a1 - a0;
        const t = span > 0 ? (srcY - a0) / span : 0;
        const b0 = anchors[i][dstIdx];
        const b1 = anchors[i + 1][dstIdx];
        return Math.round(b0 + t * (b1 - b0));
      }
    }
    return last[dstIdx];
  }

  function attachGitScrollSync() {
    detachGitScrollSync();
    const gc = state.gitCompare;
    const course = getCourse(state.currentCourseCode);
    if (!state.splitOpen || getEffectiveSplitLeftMode(course) !== "github") return;
    if (!gc.info || !gc.info.exists_in_ref) return;
    if (!els.gitOriginalFrame || !els.pageFrame) return;

    try {
      const leftWin = els.gitOriginalFrame.contentWindow;
      const rightWin = els.pageFrame.contentWindow;
      if (!leftWin || !rightWin || !leftWin.document || !rightWin.document) return;
      if (leftWin.location.href === "about:blank" || rightWin.location.href === "about:blank") return;

      recomputeGitScrollAnchors();

      const syncFrom = (side) => {
        if (!gc.syncScroll) return;
        const now = performance.now();
        if (gc.lockTarget === side && now < gc.lockUntil) return;
        if (gc.rafId) window.cancelAnimationFrame(gc.rafId);
        gc.rafId = window.requestAnimationFrame(() => {
          gc.rafId = 0;
          if (!gc.anchors || gc.anchors.length < 2) {
            recomputeGitScrollAnchors();
          }
          const reverse = side === "right";
          const srcWin = reverse ? rightWin : leftWin;
          const dstWin = reverse ? leftWin : rightWin;
          const dstSide = reverse ? "left" : "right";
          const targetY = mapAnchoredScroll(srcWin.scrollY, gc.anchors, reverse);
          gc.lockTarget = dstSide;
          gc.lockUntil = performance.now() + 95;
          try {
            dstWin.scrollTo(dstWin.scrollX, targetY);
          } catch (_) {}
        });
      };

      const onLeftScroll = () => syncFrom("left");
      const onRightScroll = () => syncFrom("right");
      leftWin.addEventListener("scroll", onLeftScroll, { passive: true });
      rightWin.addEventListener("scroll", onRightScroll, { passive: true });
      gc.detachFns.push(() => {
        try { leftWin.removeEventListener("scroll", onLeftScroll); } catch (_) {}
        try { rightWin.removeEventListener("scroll", onRightScroll); } catch (_) {}
      });

      // Recompute once late-loading WebP images settle into layout height
      const settleTimer = setTimeout(() => recomputeGitScrollAnchors(), 450);
      gc.detachFns.push(() => clearTimeout(settleTimer));
    } catch (_) {
      // Ignore if iframe is not same-origin yet
    }
  }

  function getEffectiveSplitLeftMode(course) {
    const hasMd = Boolean(course && course.has_markdown);
    if (!hasMd) return "github";
    return state.splitLeftMode === "github" ? "github" : "markdown";
  }

  function setSplitLeftMode(mode) {
    const course = getCourse(state.currentCourseCode);
    const hasMd = Boolean(course && course.has_markdown);
    const next = mode === "github" || !hasMd ? "github" : "markdown";
    state.splitLeftMode = next;
    try {
      window.localStorage.setItem("crh-split-left-mode", next);
    } catch (_) {}
    if (course) {
      syncSplitScreenView(course, { forceReloadMd: false, resetOverride: false });
    }
  }

  function hasUnsavedViewerEdits() {
    const htmlDirty = Boolean(
      state.htmlEditOpen &&
      state.htmlData &&
      typeof state.htmlDraft === "string" &&
      state.htmlDraft !== state.htmlData.content
    );
    return state.inlineEdits.size > 0 || Boolean(state.swapSession) || htmlDirty;
  }

  async function syncPageMtime(courseCode, filename, { reloadIfChanged = false, showNotice = false } = {}) {
    if (!courseCode || !filename) return null;
    const key = `${courseCode}/${filename}`;
    try {
      const qs = new URLSearchParams({ file: filename });
      const resp = await fetch(
        `/api/courses/${encodeURIComponent(courseCode)}/page-mtime?${qs.toString()}`,
        { cache: "no-store" }
      );
      if (!resp.ok) return null;
      const data = await resp.json();
      if (!data || !data.ok || typeof data.mtime !== "number") return null;
      if (state.currentCourseCode !== courseCode || state.currentFilename !== filename) {
        return data;
      }
      const prevKey = state.currentPageMtimeKey;
      const prevMtime = state.currentPageMtime;
      const changed = Boolean(
        prevKey === key &&
        typeof prevMtime === "number" &&
        Math.abs(data.mtime - prevMtime) > 0.001
      );
      state.currentPageMtimeKey = key;
      state.currentPageMtime = data.mtime;

      if (reloadIfChanged && changed && !hasUnsavedViewerEdits()) {
        const course = getCourse(courseCode);
        if (course) {
          const targetUrl = getPageUrl(course, filename);
          els.frameLoadingBar.classList.remove("hidden");
          els.pageFrame.src = `${targetUrl}?t=${Date.now()}`;
          if (state.htmlEditOpen) {
            loadHtmlSource(courseCode, filename, { forceReload: true });
          }
          if (state.splitOpen && getEffectiveSplitLeftMode(course) === "github") {
            loadGitOriginalForCurrentPage(course, { forceReload: false });
          }
          if (showNotice) {
            showToast("Local preview updated from disk");
          }
        }
      }
      return data;
    } catch (_) {
      return null;
    }
  }

  async function loadGitOriginalForCurrentPage(course, { forceReload = false } = {}) {
    if (!course || !state.currentFilename) return;
    const gc = state.gitCompare;
    const seq = ++gc.fetchSeq;

    els.gitCompareStatus.className = "git-compare-pill";
    els.gitCompareStatus.textContent = "Checking GitHub…";
    els.gitOpenOriginalLink.classList.add("hidden");

    try {
      const qs = new URLSearchParams({
        file: state.currentFilename,
        ref: gc.ref || "upstream",
      });
      const resp = await fetch(
        `/api/courses/${encodeURIComponent(course.code)}/git-compare/info?${qs.toString()}`,
        { cache: "no-store" }
      );
      const data = await resp.json();
      if (seq !== gc.fetchSeq) return;
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }

      if (typeof data.local_mtime === "number") {
        const mKey = `${course.code}/${state.currentFilename}`;
        const prevSame = state.currentPageMtimeKey === mKey && typeof state.currentPageMtime === "number";
        const diskChanged = prevSame && Math.abs(data.local_mtime - state.currentPageMtime) > 0.001;
        state.currentPageMtimeKey = mKey;
        state.currentPageMtime = data.local_mtime;
        if (diskChanged && !hasUnsavedViewerEdits()) {
          const targetUrl = getPageUrl(course, state.currentFilename);
          els.frameLoadingBar.classList.remove("hidden");
          els.pageFrame.src = `${targetUrl}?t=${Date.now()}`;
          showToast("Local preview updated from disk");
        }
      }

      gc.info = data;
      gc.ref = data.active_ref || gc.ref;
      try {
        window.localStorage.setItem("crh-git-compare-ref", gc.ref);
      } catch (_) {}

      // Populate baseline dropdown
      if (els.gitRefSelect) {
        els.gitRefSelect.innerHTML = "";
        (data.refs || []).forEach((r) => {
          const opt = document.createElement("option");
          opt.value = r.id;
          opt.textContent = `${r.label} (${r.commit_short})`;
          if (r.id === data.active_ref) opt.selected = true;
          els.gitRefSelect.appendChild(opt);
        });
      }

      if (els.splitLeftLabel) {
        const refInfo = data.active_ref_info || {};
        els.splitLeftLabel.textContent = refInfo.label || "Original on GitHub";
      }

      if (!data.exists_in_ref) {
        detachGitScrollSync();
        gc.loadedUrl = "";
        els.gitOriginalFrame.classList.add("hidden");
        els.gitOriginalFrame.src = "about:blank";
        els.gitOriginalEmpty.classList.remove("hidden");
        els.gitOriginalEmptyTitle.textContent = "New page — not on GitHub yet";
        const refLabel = (data.active_ref_info && data.active_ref_info.label) || "this GitHub branch";
        const hasUpstream = (data.refs || []).some((r) => r.id === "upstream" && r.id !== data.active_ref);
        els.gitOriginalEmptyText.textContent = hasUpstream
          ? `${data.filename} does not exist in ${refLabel}. Try switching the dropdown to your upstream GitHub branch, or review your new page on the right.`
          : `${data.filename} is a brand-new local file and has not been pushed to ${refLabel} yet.`;
        els.gitCompareStatus.className = "git-compare-pill git-compare-pill--new";
        els.gitCompareStatus.textContent = "New locally";
        updateSplitRightHeader(course, data);
        return;
      }

      els.gitOriginalEmpty.classList.add("hidden");
      els.gitOriginalFrame.classList.remove("hidden");
      els.gitOpenOriginalLink.href = data.preview_url;
      els.gitOpenOriginalLink.classList.remove("hidden");

      if (data.has_diff) {
        els.gitCompareStatus.className = "git-compare-pill git-compare-pill--diff";
        els.gitCompareStatus.textContent =
          data.added_lines || data.removed_lines
            ? `Modified (+${data.added_lines} / -${data.removed_lines})`
            : "Modified locally";
      } else {
        els.gitCompareStatus.className = "git-compare-pill git-compare-pill--same";
        els.gitCompareStatus.textContent = "Matches GitHub";
      }
      updateSplitRightHeader(course, data);

      const targetUrl = forceReload ? `${data.preview_url}?t=${Date.now()}` : data.preview_url;
      if (forceReload || gc.loadedUrl !== data.preview_url) {
        gc.loadedUrl = data.preview_url;
        detachGitScrollSync();
        els.gitOriginalFrame.src = targetUrl;
      } else {
        attachGitScrollSync();
      }
    } catch (err) {
      if (seq !== gc.fetchSeq) return;
      detachGitScrollSync();
      els.gitCompareStatus.className = "git-compare-pill";
      els.gitCompareStatus.textContent = "Unavailable";
      els.gitOriginalFrame.classList.add("hidden");
      els.gitOriginalEmpty.classList.remove("hidden");
      els.gitOriginalEmptyTitle.textContent = "Could not load original GitHub HTML";
      els.gitOriginalEmptyText.textContent = err.message || String(err);
    }
  }

  function syncSplitScreenView(course, { forceReloadMd = false, resetOverride = false } = {}) {
    const hasMd = Boolean(course && course.has_markdown);
    els.splitToggleBtn.disabled = !course;
    els.splitToggleBtn.title = hasMd
      ? "Compare Markdown or original GitHub HTML on the left with your edited lesson on the right"
      : "Compare original GitHub HTML on the left with your edited lesson on the right";

    const active = Boolean(course) && state.splitOpen;
    els.splitToggleBtn.classList.toggle("is-active", active);
    els.splitToggleBtn.setAttribute("aria-pressed", String(active));
    syncTopbarMenusUi();
    els.markdownPane.classList.toggle("hidden", !active);
    els.splitDivider.classList.toggle("hidden", !active);
    if (els.splitRightHeader) {
      els.splitRightHeader.classList.toggle("hidden", !active);
    }

    if (!active) {
      detachGitScrollSync();
      scheduleSplitHeaderSync();
      return;
    }

    updateSplitRightHeader(course, state.gitCompare.info);
    applySplitRatio(state.splitRatio, { persist: false });

    const mode = getEffectiveSplitLeftMode(course);
    if (els.splitModeMd) {
      els.splitModeMd.disabled = !hasMd;
      els.splitModeMd.title = hasMd ? "Show local Markdown on the left" : "No local Markdown folder linked for this course";
      els.splitModeMd.classList.toggle("is-active", mode === "markdown");
      els.splitModeMd.setAttribute("aria-selected", String(mode === "markdown"));
    }
    if (els.splitModeGit) {
      els.splitModeGit.classList.toggle("is-active", mode === "github");
      els.splitModeGit.setAttribute("aria-selected", String(mode === "github"));
    }
    if (els.mdControlsWrap) els.mdControlsWrap.classList.toggle("hidden", mode !== "markdown");
    if (els.gitOriginalWrap) els.gitOriginalWrap.classList.toggle("hidden", mode !== "github");

    if (mode === "github") {
      exitGdocsVisualReview({ rerenderMarkdown: false });
      if (els.gitSyncScrollCb) els.gitSyncScrollCb.checked = state.gitCompare.syncScroll;
      loadGitOriginalForCurrentPage(course, { forceReload: forceReloadMd });
      return;
    }

    detachGitScrollSync();
    if (els.splitLeftLabel) {
      els.splitLeftLabel.textContent = state.gdocsReview ? "Google Doc review" : "Local Markdown";
    }
    populateMarkdownDropdown(course);

    if (resetOverride) {
      state.manualMarkdownOverride = false;
    }

    const currentPage = course.pages.find((p) => p.filename === state.currentFilename);
    const matchedMd = (currentPage && currentPage.markdown_file) || "";
    const fallbackMd =
      course.markdown_files && course.markdown_files.length > 0
        ? course.markdown_files[0].filename
        : "";
    const targetMd = state.manualMarkdownOverride && state.currentMarkdownFile
      ? state.currentMarkdownFile
      : matchedMd || fallbackMd;

    const alreadyLoaded =
      !forceReloadMd &&
      state.markdownData &&
      state.markdownData.course_code === course.code &&
      state.markdownData.filename === targetMd;

    if (!alreadyLoaded) {
      loadMarkdownFile(course, targetMd, { scrollTop: !forceReloadMd }).then(() => {
        scheduleSplitHeaderSync();
      });
    } else {
      const isMatched = Boolean(matchedMd && matchedMd === targetMd);
      els.markdownMatchBtn.classList.toggle("hidden", !matchedMd || isMatched);
      scheduleSplitHeaderSync();
    }
  }

  function setSplitOpen(wantOpen, { announce = false } = {}) {
    const course = getCourse(state.currentCourseCode);
    if (wantOpen && !course) {
      return;
    }

    const wasOpen = state.splitOpen;
    state.splitOpen = Boolean(wantOpen);
    window.localStorage.setItem("crh-split-open", String(state.splitOpen));

    if (state.splitOpen && !wasOpen) {
      state.sidebarOpenBeforeSplit = state.sidebarOpen;
      state.sidebarOpen = false;
      state.sidebarAutoCollapsed = true;
      applySidebarState();
    } else if (!state.splitOpen && wasOpen) {
      state.sidebarOpen = state.sidebarOpenBeforeSplit;
      state.sidebarAutoCollapsed = false;
      applySidebarState();
    }

    if (course) {
      syncSplitScreenView(course, { resetOverride: false });
    }

    if (announce) {
      showToast(state.splitOpen ? "Split screen on" : "Split screen off");
    }
  }

  function formatRelativeTime(iso) {
    if (!iso) return "";
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
    if (diffSec < 60) return "Updated just now";
    if (diffSec < 3600) {
      const mins = Math.floor(diffSec / 60);
      return `Updated ${mins} min ago`;
    }
    if (diffSec < 86400) {
      const hrs = Math.floor(diffSec / 3600);
      return `Updated ${hrs} hr${hrs === 1 ? "" : "s"} ago`;
    }
    return (
      "Updated " +
      date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" })
    );
  }

  function getCourse(code) {
    return state.courses.find((c) => c.code === code) || null;
  }

  async function fetchCourses({ silent = false } = {}) {
    try {
      const res = await fetch("/api/courses", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      state.courses = Array.isArray(data.courses) ? data.courses : [];
      state.branch = data.branch || "";
      if (data.active_desk) {
        state.activeDesk = data.active_desk;
      }

      if (state.branch) {
        const deskTag = state.activeDesk ? `${state.activeDesk.short_label} | ` : "";
        els.branchName.textContent = `${deskTag}${state.branch}`;
        els.branchPill.title = state.activeDesk ? `Active desk: ${state.activeDesk.path} (${state.branch})` : `Active Git branch: ${state.branch}`;
        els.branchPill.classList.remove("hidden");
      } else {
        els.branchPill.classList.add("hidden");
      }
      els.homeError.classList.add("hidden");
      renderHomeNotificationBell();
      return true;
    } catch (err) {
      if (!silent) {
        els.homeError.textContent = `Could not load local courses (${err.message}).`;
        els.homeError.classList.remove("hidden");
      }
      return false;
    }
  }

  async function toggleStar(courseCode) {
    const course = getCourse(courseCode);
    if (!course) return;
    const nextStarred = !course.starred;
    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/star`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ starred: nextStarred }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await fetchCourses({ silent: true });
      if (state.currentCourseCode) {
        renderViewerChrome();
      } else {
        renderHome();
      }
      showToast(nextStarred ? `Pinned ${course.title}` : `Unpinned ${course.title}`);
    } catch (_) {
      showToast("Unable to update pin state");
    }
  }

  function createCourseCard(course) {
    const card = document.createElement("article");
    card.className = "gc-card" + (course.active ? " is-active-card" : "");
    card.tabIndex = 0;

    const main = document.createElement("div");
    main.className = "gc-card-main";

    const isPath = course.entry_type === "learning_path";
    const tile = document.createElement("div");
    tile.className = "gc-card-tile";
    tile.innerHTML = courseTileIconSvg(course.active, isPath);
    const tileCode = document.createElement("span");
    tileCode.className = "gc-card-tile-code";
    tileCode.textContent = isPath ? "PATH" : (course.level || (course.lesson_count ? `${course.lesson_count}L` : "HTML"));
    tile.appendChild(tileCode);

    const body = document.createElement("div");
    body.className = "gc-card-body";

    const top = document.createElement("div");
    top.className = "gc-card-top";

    const badges = document.createElement("div");
    badges.className = "gc-card-badges";

    const codeBadge = document.createElement("span");
    codeBadge.className = "gc-badge gc-badge-code";
    codeBadge.textContent = course.display_code || course.code;
    badges.appendChild(codeBadge);

    if (course.level) {
      const levelBadge = document.createElement("span");
      levelBadge.className = "gc-badge gc-badge-level";
      levelBadge.textContent = course.level;
      badges.appendChild(levelBadge);
    }

    if (course.modified_count > 0) {
      const modBadge = document.createElement("span");
      modBadge.className = "gc-badge gc-badge-edited";
      modBadge.textContent =
        course.modified_html_count > 0
          ? `${course.modified_html_count} edited`
          : `${course.modified_count} edited`;
      badges.appendChild(modBadge);
    } else if (course.untracked_count > 0) {
      const draftBadge = document.createElement("span");
      draftBadge.className = "gc-badge gc-badge-draft";
      draftBadge.textContent = "Draft files";
      badges.appendChild(draftBadge);
    }

    if (course.open_review_count > 0) {
      const revBadge = document.createElement("span");
      revBadge.className = "gc-badge gc-badge-level";
      revBadge.textContent = `${course.open_review_count} in queue`;
      badges.appendChild(revBadge);
    }

    const starBtn = document.createElement("button");
    starBtn.type = "button";
    starBtn.className = "icon-btn icon-btn-sm star-btn" + (course.starred ? " is-starred" : "");
    starBtn.title = course.starred ? "Unpin from Actively working on" : "Pin to Actively working on";
    starBtn.setAttribute("aria-label", starBtn.title);
    starBtn.innerHTML = starIconSvg(course.starred);
    starBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleStar(course.code);
    });

    top.appendChild(badges);
    top.appendChild(starBtn);

    const title = document.createElement("h3");
    title.className = "gc-card-title";
    title.textContent = course.title;

    const meta = document.createElement("div");
    meta.className = "gc-card-meta";
    const parts = [];
    if (course.lesson_count > 0) {
      parts.push(`${course.lesson_count} lesson${course.lesson_count === 1 ? "" : "s"}`);
    }
    if (course.page_count > 0) {
      parts.push(`${course.page_count} page${course.page_count === 1 ? "" : "s"}`);
    } else if (course.total_page_count > 0) {
      parts.push(`${course.total_page_count} draft page${course.total_page_count === 1 ? "" : "s"}`);
    }
    const relTime = formatRelativeTime(course.last_modified);
    if (relTime) parts.push(relTime);

    parts.forEach((txt, i) => {
      if (i > 0) {
        const sep = document.createElement("span");
        sep.className = "meta-sep";
        sep.textContent = "·";
        meta.appendChild(sep);
      }
      const span = document.createElement("span");
      span.textContent = txt;
      meta.appendChild(span);
    });

    body.appendChild(top);
    body.appendChild(title);
    body.appendChild(meta);

    main.appendChild(tile);
    main.appendChild(body);

    const actions = document.createElement("div");
    actions.className = "gc-card-actions";

    const actionsLeft = document.createElement("div");
    actionsLeft.className = "gc-card-actions-left";

    const reviewBtn = document.createElement("button");
    reviewBtn.type = "button";
    reviewBtn.className = course.active ? "btn btn-tonal btn-compact" : "btn btn-text btn-compact";
    reviewBtn.textContent = "Review pages";
    reviewBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openCourse(course.code, course.default_page);
    });

    const pushBtn = document.createElement("button");
    pushBtn.type = "button";
    pushBtn.className = course.active ? "btn btn-outlined btn-compact" : "btn btn-text btn-compact";
    pushBtn.textContent = "Push to GitHub";
    pushBtn.title = "Commit and push this course to GitHub, or open a Pull Request once all issues are closed";
    pushBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openGithubPublishPanel(course.code);
    });

    const directLink = document.createElement("a");
    directLink.className = "btn btn-text btn-compact";
    directLink.href = getPageUrl(course, course.default_page);
    directLink.target = "_blank";
    directLink.rel = "noopener";
    directLink.textContent = "Open in new tab ↗";
    directLink.addEventListener("click", (e) => e.stopPropagation());

    actionsLeft.appendChild(reviewBtn);
    actionsLeft.appendChild(pushBtn);

    const df = course.drive_folder;
    if (df && df.linked && df.folder_url) {
      const dfGroup = document.createElement("span");
      dfGroup.className = "gc-card-drive-group";

      const dfLink = document.createElement("a");
      dfLink.className = "btn btn-text btn-compact";
      dfLink.href = df.folder_url;
      dfLink.target = "_blank";
      dfLink.rel = "noopener";
      dfLink.textContent = "Drive folder ↗";
      dfLink.title = df.folder_name ? `Open Google Drive folder: ${df.folder_name}` : "Open Google Drive folder";
      dfLink.addEventListener("click", (e) => e.stopPropagation());

      const dfEdit = document.createElement("button");
      dfEdit.type = "button";
      dfEdit.className = "btn btn-text btn-compact gc-card-drive-edit";
      dfEdit.textContent = "Edit";
      dfEdit.title = "Edit or scan this course's Google Drive folder";
      dfEdit.addEventListener("click", (e) => {
        e.stopPropagation();
        openDriveFolderModal(course.code);
      });

      dfGroup.appendChild(dfLink);
      dfGroup.appendChild(dfEdit);
      actionsLeft.appendChild(dfGroup);
    } else {
      const dfAdd = document.createElement("button");
      dfAdd.type = "button";
      dfAdd.className = "btn btn-text btn-compact";
      dfAdd.textContent = "Add Drive folder";
      dfAdd.title = "Link this course's Google Drive folder";
      dfAdd.addEventListener("click", (e) => {
        e.stopPropagation();
        openDriveFolderModal(course.code);
      });
      actionsLeft.appendChild(dfAdd);
    }

    actions.appendChild(actionsLeft);
    actions.appendChild(directLink);

    card.appendChild(main);
    card.appendChild(actions);

    card.addEventListener("click", () => openCourse(course.code, course.default_page));
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openCourse(course.code, course.default_page);
      }
    });

    return card;
  }

  function renderHome() {
    document.title = "CLS ID Hub";
    leaveBlueprintPage();
    els.homeView.classList.remove("hidden");
    els.viewerView.classList.add("hidden");

    const q = state.searchQuery.trim().toLowerCase();
    const matchesQuery = (c) =>
      !q ||
      c.title.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q) ||
      (c.display_code && c.display_code.toLowerCase().includes(q)) ||
      (c.learning_path && c.learning_path.toLowerCase().includes(q)) ||
      (Array.isArray(c.pages) && c.pages.some((p) => p.filename.toLowerCase().includes(q)));

    const allActive = state.courses.filter((c) => c.active);
    const regularCourses = state.courses.filter((c) => c.entry_type !== "learning_path");
    els.activeCount.textContent = String(allActive.length);
    els.allCount.textContent = String(state.courses.length);
    els.expandAllCount.textContent = String(regularCourses.length);

    // Top active course summary card
    const activeDesk = getActiveDesk();
    if (allActive.length > 0) {
      const top = allActive[0];
      els.bannerCode.textContent = top.display_code || top.code;
      els.bannerTitle.textContent = top.title;
      if (els.bannerDeskPill) {
        if (activeDesk) {
          const branchBit = activeDesk.branch ? ` · ${activeDesk.branch}` : "";
          els.bannerDeskPill.textContent = `${formatDeskShortTag(activeDesk)}${branchBit}`;
          els.bannerDeskPill.title = activeDesk.path || "";
          els.bannerDeskPill.classList.remove("hidden");
        } else {
          els.bannerDeskPill.classList.add("hidden");
        }
      }
      if (els.bannerPrLink) {
        const matchedPr = (state.homePeerReviews || []).find((r) => r && r.course_code === top.code);
        if (matchedPr) {
          els.bannerPrLink.href = `/peer-review#/${encodeURIComponent(top.code)}`;
          els.bannerPrLink.classList.remove("hidden");
        } else {
          els.bannerPrLink.classList.add("hidden");
        }
      }
      const editDetail =
        top.modified_html_count > 0
          ? `${top.modified_html_count} locally edited HTML page${top.modified_html_count === 1 ? "" : "s"} ready to review before committing to GitHub.`
          : `${top.page_count} course page${top.page_count === 1 ? "" : "s"} ready for local preview.`;
      els.bannerDesc.textContent = editDetail;
      els.bannerCtaBtn.onclick = () => openCourse(top.code, top.default_page);
      if (els.bannerPushBtn) {
        els.bannerPushBtn.onclick = () => openGithubPublishPanel(top.code);
      }
      els.bannerNewtabLink.href = getPageUrl(top, top.default_page);
      els.featureBanner.classList.remove("hidden");
    } else {
      els.featureBanner.classList.add("hidden");
    }

    if (els.activeSectionTitle) {
      els.activeSectionTitle.textContent = activeDesk
        ? `Actively working on · ${activeDesk.short_label || formatDeskShortTag(activeDesk)}`
        : "Actively working on";
    }
    if (els.activeSectionHint) {
      els.activeSectionHint.textContent =
        activeDesk && activeDesk.branch
          ? `Branch ${activeDesk.branch} · courses with local edits or pinned with a star`
          : "Courses with local edits or pinned with a star";
    }

    const showAll = state.filterMode === "all" || q.length > 0;
    els.filterActiveBtn.classList.toggle("is-selected", state.filterMode === "active");
    els.filterAllBtn.classList.toggle("is-selected", state.filterMode === "all");

    const activeCourses = state.courses.filter((c) => c.active && matchesQuery(c));
    const visiblePaths = state.courses.filter((c) => c.entry_type === "learning_path" && !c.active && matchesQuery(c));
    const otherCourses = state.courses.filter((c) => c.entry_type !== "learning_path" && !c.active && matchesQuery(c));

    els.activeGrid.innerHTML = "";
    activeCourses.forEach((c) => els.activeGrid.appendChild(createCourseCard(c)));

    const showActiveEmpty = activeCourses.length === 0 && !showAll;
    els.activeEmpty.classList.toggle("hidden", !showActiveEmpty);
    els.activeSection.classList.toggle("hidden", activeCourses.length === 0 && showAll);

    els.pathsGrid.innerHTML = "";
    if (visiblePaths.length > 0) {
      visiblePaths.forEach((c) => els.pathsGrid.appendChild(createCourseCard(c)));
      els.pathsSection.classList.remove("hidden");
    } else {
      els.pathsSection.classList.add("hidden");
    }

    els.otherGrid.innerHTML = "";
    if (showAll && otherCourses.length > 0) {
      otherCourses.forEach((c) => els.otherGrid.appendChild(createCourseCard(c)));
      els.otherSectionHeading.textContent =
        activeCourses.length > 0 ? "Other courses in repository" : "All courses in repository";
      els.otherSection.classList.remove("hidden");
    } else {
      els.otherSection.classList.add("hidden");
    }

    if (q && activeCourses.length === 0 && visiblePaths.length === 0 && otherCourses.length === 0) {
      els.activeSection.classList.remove("hidden");
      els.activeEmpty.classList.remove("hidden");
      els.activeEmpty.querySelector(".empty-title").textContent = "No matching courses";
      els.activeEmpty.querySelector(".empty-text").textContent = `No courses matched "${state.searchQuery}".`;
      els.showAllFromEmpty.classList.add("hidden");
    } else if (showActiveEmpty) {
      els.activeEmpty.querySelector(".empty-title").textContent = "No courses currently marked as active";
      els.activeEmpty.querySelector(".empty-text").textContent =
        "Courses with uncommitted edits appear here automatically, or you can star any course from the full repository list.";
      els.showAllFromEmpty.classList.remove("hidden");
    }

    const showExpandCta = !showAll && otherCourses.length > 0 && activeCourses.length > 0;
    els.allCoursesCta.classList.toggle("hidden", !showExpandCta);

    renderWorkTracker();
    renderHomePeerReviews();
    renderHomeNotificationBell();
  }

  /* ==================== MY JOBS & TASKS WORK TRACKER ==================== */

  const WT_CATEGORY_LABELS = {
    course: "Course",
    path: "Learning path",
    sheet: "Audit sheet / Doc",
    tool: "Tool",
    other: "Workstream",
  };

  const WT_STATUS_LABELS = {
    active: "Active",
    paused: "Paused",
    closed: "Closed",
  };

  function formatShortDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  const WT_TASK_STATE_LABELS = {
    not_started: "Not started",
    in_progress: "In progress",
    waiting: "Waiting",
    done: "Done",
  };

  const WT_AUTHOR_LABELS = {
    user: "You",
    jetski: "Jetski",
    system: "Tracker",
  };

  function formatShortDateTime(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  }

  function extractConversationId(res) {
    if (!res || typeof res !== "object") return "";
    return (
      res.conversationId ||
      res.conversation_id ||
      (res.response && (res.response.conversationId || res.response.conversation_id)) ||
      res.id ||
      ""
    );
  }

  function openChatSplitBesideHub(convId) {
    if (!isJetskiSidecar() || !convId) return false;
    try {
      window.sidecar.ui.toggleConversation(convId, { split: "right", replace: true });
      return true;
    } catch (_) {
      return false;
    }
  }

  function applyWorkTrackerPayload(payload, { skipIfUnchanged = false } = {}) {
    if (!payload || !Array.isArray(payload.jobs)) return;
    const sig = JSON.stringify({ updated_at: payload.updated_at || "", summary: payload.summary || {}, jobs: payload.jobs });
    state.workTracker.lastFetchedAt = Date.now();
    if (payload.tracker_file) {
      state.workTracker.trackerFile = payload.tracker_file;
    }
    if (skipIfUnchanged && state.workTracker.loaded && sig === state.workTracker.lastPayloadSig) {
      return;
    }
    state.workTracker.lastPayloadSig = sig;
    state.workTracker.jobs = payload.jobs;
    state.workTracker.summary = payload.summary || state.workTracker.summary;
    state.workTracker.loaded = true;
    renderWorkTracker();
    renderHomeNotificationBell();
    if (state.workTracker.activeDrawer) {
      renderTaskDrawer({ preserveInputs: true });
    }
  }

  async function fetchWorkTracker({ silent = false, skipIfUnchanged = false } = {}) {
    state.workTracker.loading = true;
    try {
      const resp = await fetch("/api/work-tracker", { cache: "no-store" });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      applyWorkTrackerPayload(data, { skipIfUnchanged });
      return true;
    } catch (err) {
      if (!silent) showToast(`Could not load work tracker: ${err.message}`);
      return false;
    } finally {
      state.workTracker.loading = false;
    }
  }

  function refreshWorkTrackerOnFocus() {
    if (state.currentCourseCode || state.workTracker.loading) return;
    if (els.jobModal && !els.jobModal.classList.contains("hidden")) return;
    if (els.gdocsCompareModal && !els.gdocsCompareModal.classList.contains("hidden")) return;
    if (els.docPreviewModal && !els.docPreviewModal.classList.contains("hidden")) return;
    const hasDraftInput = Array.from(document.querySelectorAll(".wt-add-task-input")).some((el) => el.value.trim());
    if (hasDraftInput) return;
    if (state.workTracker.activeDrawer) {
      const activeEl = document.activeElement;
      if (activeEl && els.taskDrawer && els.taskDrawer.contains(activeEl) && (activeEl.tagName === "TEXTAREA" || activeEl.tagName === "INPUT")) {
        return;
      }
    }
    if (Date.now() - (state.workTracker.lastFetchedAt || 0) < 3000) return;
    fetchWorkTracker({ silent: true, skipIfUnchanged: true });
  }

  async function copyTextToClipboard(text, fallbackLabel = "Copy this prompt into Jetski:") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      window.prompt(fallbackLabel, text);
      return false;
    }
  }

  function buildJobJetskiPrompt(job, customNote = "") {
    const tasks = Array.isArray(job.tasks) ? job.tasks : [];
    const openCount = tasks.filter((t) => !t.done).length;
    const fileRef = state.workTracker.trackerFile ? ` (${state.workTracker.trackerFile})` : "";
    const statusWord = job.status === "paused" ? "paused " : "";
    const base =
      openCount > 0
        ? `Continue the ${statusWord}CLS ID Hub job "${job.title}" (${openCount} open task${openCount === 1 ? "" : "s"}). Read my live job tracker${fileRef}, show me what is complete and outstanding so we can pick up right where we left off, and automatically log progress updates and check off completed tasks as we go.`
        : `Review the CLS ID Hub job "${job.title}" (all checklist tasks are done). Read my live job tracker${fileRef}, confirm whether anything else is needed, and help me close the job in CLS ID Hub when ready.`;
    return customNote ? `${base}\n\nNote: ${customNote}` : base;
  }

  function buildTaskJetskiPrompt(job, task, customNote = "") {
    const fileRef = state.workTracker.trackerFile ? ` (${state.workTracker.trackerFile})` : "";
    const base = `Continue 1 task from my CLS ID Hub job "${job.title}": "${task.text}". Read the task's current progress summary and history in my live tracker${fileRef} first, help me complete this step, log progress updates in the tracker, and check it off when done.`;
    return customNote ? `${base}\n\nNote: ${customNote}` : base;
  }

  async function sendToJetskiForJobOrTask({ job, task = null, customNote = "", mode = "linked" } = {}) {
    if (!job || state.workTracker.sendingToJetski) return false;
    const prompt = task ? buildTaskJetskiPrompt(job, task, customNote) : buildJobJetskiPrompt(job, customNote);

    if (!isJetskiSidecar()) {
      const ok = await copyTextToClipboard(prompt, "Copy this prompt into Jetski:");
      if (ok) {
        showToast(task ? "Copied task prompt — paste into Jetski" : `Copied prompt for "${job.title}" — paste into Jetski`);
      }
      return ok;
    }

    state.workTracker.sendingToJetski = true;
    try {
      let targetConvId = "";
      if (mode === "current" && window.sidecar.conversationId) {
        targetConvId = window.sidecar.conversationId;
      } else if (mode === "linked") {
        targetConvId = (task && task.conversation_id) || job.conversation_id || window.sidecar.conversationId || "";
      }

      let finalConvId = targetConvId;
      if (targetConvId) {
        await window.sidecar.agent.sendMessage(prompt, targetConvId);
        openChatSplitBesideHub(targetConvId);
        showToast("Sent to Jetski — opened chat beside CLS ID Hub");
      } else {
        const chatTitle = task ? `${job.title}: ${task.text.slice(0, 48)}` : job.title;
        const res = await window.sidecar.agent.startConversation(prompt, chatTitle);
        finalConvId = extractConversationId(res);
        if (finalConvId) {
          openChatSplitBesideHub(finalConvId);
          showToast("Started linked Jetski chat beside CLS ID Hub");
        } else {
          showToast("Sent to new Jetski chat");
        }
      }

      if (finalConvId) {
        if (!job.conversation_id || mode === "new") {
          await fetch(`/api/work-tracker/jobs/${encodeURIComponent(job.id)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ conversation_id: finalConvId, conversation_title: job.title, author: "user" }),
          })
            .then((r) => r.json())
            .then((d) => {
              if (d && d.ok && d.tracker) applyWorkTrackerPayload(d.tracker);
            })
            .catch(() => {});
        }
        if (task) {
          const histSummary = customNote
            ? `Sent message to Jetski: "${customNote}"`
            : "Resumed this task with Jetski.";
          await fetch(
            `/api/work-tracker/jobs/${encodeURIComponent(job.id)}/tasks/${encodeURIComponent(task.id)}/history`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                summary: histSummary,
                author: "user",
                kind: "chat",
                conversation_id: finalConvId,
                state: !task.done && task.state === "not_started" ? "in_progress" : undefined,
              }),
            }
          )
            .then((r) => r.json())
            .then((d) => {
              if (d && d.ok && d.tracker) applyWorkTrackerPayload(d.tracker);
            })
            .catch(() => {});
        }
      }
      return true;
    } catch (err) {
      await copyTextToClipboard(prompt, "Could not send directly to Jetski — copy this prompt instead:");
      showToast(`Could not send directly (${err.message || "check extension permissions"}) — prompt copied instead`);
      return false;
    } finally {
      state.workTracker.sendingToJetski = false;
    }
  }

  function flashButtonCopied(btn, copiedHtml, originalHtml) {
    btn.classList.add("is-copied");
    btn.innerHTML = copiedHtml;
    setTimeout(() => {
      btn.classList.remove("is-copied");
      btn.innerHTML = originalHtml;
    }, 1800);
  }

  function getActiveDesk() {
    if (state.activeDesk) return state.activeDesk;
    return (state.desks || []).find((d) => d.is_active) || (state.desks || [])[0] || null;
  }

  function formatDeskShortTag(desk) {
    if (!desk) return "";
    return desk.desk_number ? `Desk ${desk.desk_number}` : (desk.short_label || desk.label || "");
  }

  function resolveCourseDesk(courseCode) {
    if (!courseCode) return null;
    const desks = state.desks || [];
    const activeDesk = getActiveDesk();
    if (desks.length === 0) return null;

    const dirtyMatches = desks.filter(
      (d) => Array.isArray(d.dirty_course_codes) && d.dirty_course_codes.includes(courseCode)
    );
    if (dirtyMatches.length > 0) {
      const activeDirty = activeDesk && dirtyMatches.find((d) => d.path === activeDesk.path);
      return activeDirty || dirtyMatches[0];
    }

    const presentMatches = desks.filter(
      (d) => Array.isArray(d.course_codes) && d.course_codes.includes(courseCode)
    );
    if (presentMatches.length === 1) {
      return presentMatches[0];
    }
    if (presentMatches.length > 1) {
      const activePresent = activeDesk && presentMatches.find((d) => d.path === activeDesk.path);
      return activePresent || presentMatches[0];
    }
    return null;
  }

  function resolveJobDeskInfo(job) {
    const activeDesk = getActiveDesk();
    const code = job && job.course_code ? String(job.course_code).trim() : "";
    const explicitPath = job && job.desk_path ? String(job.desk_path).trim() : "";

    let targetDesk = null;
    if (explicitPath) {
      targetDesk = (state.desks || []).find((d) => d.path === explicitPath) || null;
    }
    if (!targetDesk && code) {
      targetDesk = resolveCourseDesk(code);
    }
    if (!targetDesk) {
      return {
        kind: "global",
        label: "All desks",
        shortTag: "All desks",
        branch: "",
        deskPath: "",
        matchesActive: true,
      };
    }
    const isMatch = Boolean(activeDesk && targetDesk.path === activeDesk.path);
    const shortTag = formatDeskShortTag(targetDesk);
    return {
      kind: isMatch ? "active_desk" : "other_desk",
      label: targetDesk.short_label || shortTag,
      shortTag,
      branch: targetDesk.branch || "",
      deskPath: targetDesk.path || "",
      matchesActive: isMatch,
    };
  }

  function buildDeskPillEl(deskInfo) {
    if (!deskInfo) return null;
    if (deskInfo.kind === "other_desk" && deskInfo.deskPath) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "wt-desk-pill wt-desk-pill--other";
      btn.textContent = deskInfo.label;
      btn.title = `Lives on ${deskInfo.label}${deskInfo.branch ? ` (${deskInfo.branch})` : ""}. Click to switch active Desk.`;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        switchActiveDesk(deskInfo.deskPath);
      });
      return btn;
    }
    const span = document.createElement("span");
    if (deskInfo.kind === "active_desk") {
      span.className = "wt-desk-pill wt-desk-pill--active";
      span.textContent = deskInfo.label;
      span.title = deskInfo.branch ? `Active desk · branch ${deskInfo.branch}` : "Active desk";
    } else {
      span.className = "wt-desk-pill wt-desk-pill--global";
      span.textContent = "All desks";
      span.title = "Hub-wide workstream visible across all desks";
    }
    return span;
  }

  function setWorkTrackerDeskScope(scope) {
    const next = scope === "all" ? "all" : "active";
    state.workTracker.deskScope = next;
    try {
      window.localStorage.setItem("crh-wt-desk-scope", next);
    } catch (_) {}
    renderWorkTracker();
  }

  function setWorkTrackerViewMode(mode) {
    const next = mode === "jobs" ? "jobs" : "focus";
    state.workTracker.viewMode = next;
    try {
      window.localStorage.setItem("crh-wt-view", next);
    } catch (_) {}
    renderWorkTracker();
  }

  async function runTaskAction(action, job, task) {
    if (!action || !action.kind) return;
    if (action.kind === "gdocs_compare") {
      openGdocsCompareModal({
        courseCode: action.course_code || (job && job.course_code) || "",
        markdownFile: action.markdown_file || "",
        docUrl: action.doc_url || "",
        jobId: job ? job.id : "",
        taskId: task ? task.id : "",
      });
    } else if (action.kind === "doc_preview") {
      openDocPreviewModal({
        filePath: action.file_path || "",
        label: action.label || "Document preview",
        copyable: Boolean(action.copyable),
      });
    } else if (action.kind === "git_diff") {
      openGitDiffPreviewModal({
        scope: action.scope || "",
        label: action.label || "Uncommitted Git changes",
      });
    } else if (action.kind === "course_page") {
      if (state.workTracker.activeDrawer) closeTaskDrawer();
      const targetCode = action.course_code || (job && job.course_code) || "";
      if (targetCode && !getCourse(targetCode)) {
        const targetDesk = resolveCourseDesk(targetCode);
        const activeDesk = getActiveDesk();
        if (targetDesk && (!activeDesk || targetDesk.path !== activeDesk.path)) {
          await switchActiveDesk(targetDesk.path);
        }
      }
      openCourse(targetCode, action.filename || "");
    }
  }

  function buildTaskActionElement(action, job, task, { primary = false } = {}) {
    if (!action || !action.kind) return null;
    if (action.kind === "url" && action.url) {
      const a = document.createElement("a");
      a.className = primary ? "btn btn-filled btn-xs" : "btn btn-outlined btn-xs";
      a.href = action.url;
      a.target = "_blank";
      a.rel = "noopener";
      a.textContent = `${action.label || "Open"} ↗`;
      return a;
    }
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = primary ? "btn btn-filled btn-xs" : "btn btn-outlined btn-xs";
    btn.textContent = action.label || "Open";
    btn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      runTaskAction(action, job, task);
    });
    return btn;
  }

  function renderFocusQueue(q, scopedJobs = null, otherDeskActiveCount = 0) {
    if (!els.wtFocusContainer) return;
    const wt = state.workTracker;
    const jobsPool = Array.isArray(scopedJobs) ? scopedJobs : (wt.jobs || []);
    const activeJobs = jobsPool.filter((j) => j.status === "active");
    const pausedJobs = jobsPool.filter((j) => j.status === "paused");

    const entries = [];
    activeJobs.forEach((job) => {
      (job.tasks || []).forEach((task) => {
        if (task.done) return;
        if (q) {
          const hay = `${job.title} ${task.text} ${task.outstanding_summary || ""} ${job.notes || ""}`.toLowerCase();
          if (!hay.includes(q)) return;
        }
        entries.push({ job, task, prio: Number(task.priority || 2) });
      });
    });

    entries.sort((a, b) => a.prio - b.prio);
    els.wtFocusContainer.innerHTML = "";

    if (entries.length === 0) {
      const doneBox = document.createElement("div");
      doneBox.className = "wt-focus-all-done";
      if (q) {
        doneBox.innerHTML = `<p class="empty-title">No open focus steps matched "${escapeHtml(state.searchQuery)}"</p>`;
      } else {
        doneBox.innerHTML =
          '<p class="empty-title">All active tasks are complete</p><p class="empty-text">Switch to <strong>By job</strong> to close completed jobs or resume paused workstreams.</p>';
      }
      els.wtFocusContainer.appendChild(doneBox);
      return;
    }

    const groups = [
      { key: 1, title: "Complete and publish first", items: entries.filter((e) => e.prio <= 1) },
      { key: 2, title: "Next up", items: entries.filter((e) => e.prio > 1) },
    ].filter((g) => g.items.length > 0);

    let stepNum = 0;
    groups.forEach((group) => {
      const sec = document.createElement("div");
      sec.className = "wt-focus-group";

      const head = document.createElement("div");
      head.className = "wt-focus-group-head";
      head.innerHTML = `<h2 class="wt-focus-group-title">${escapeHtml(group.title)} (${group.items.length})</h2>`;
      sec.appendChild(head);

      const list = document.createElement("div");
      list.className = "wt-focus-list";

      group.items.forEach(({ job, task, prio }) => {
        stepNum += 1;
        const item = document.createElement("article");
        item.className = `wt-focus-item ${prio <= 1 ? "wt-focus-item--p1" : "wt-focus-item--p2"}`;

        const checkCol = document.createElement("div");
        checkCol.className = "wt-focus-check-col";
        const num = document.createElement("span");
        num.className = "wt-focus-step-num";
        num.textContent = String(stepNum);
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "wt-task-checkbox";
        cb.checked = false;
        cb.setAttribute("aria-label", `Mark "${task.text}" complete`);
        cb.addEventListener("change", () => handleToggleTask(job.id, task.id, cb.checked));
        checkCol.appendChild(num);
        checkCol.appendChild(cb);

        const body = document.createElement("div");
        body.className = "wt-focus-body";

        const top = document.createElement("div");
        top.className = "wt-focus-top";
        const jobPill = document.createElement("span");
        jobPill.className = "wt-focus-job-pill";
        jobPill.textContent = job.title;
        top.appendChild(jobPill);
        const deskPill = buildDeskPillEl(resolveJobDeskInfo(job));
        if (deskPill) top.appendChild(deskPill);
        const tState = task.state || "not_started";
        if (tState === "in_progress" || tState === "waiting") {
          const stPill = document.createElement("span");
          stPill.className = `wt-task-state-pill wt-task-state-pill--${tState}`;
          stPill.textContent = WT_TASK_STATE_LABELS[tState] || tState;
          top.appendChild(stPill);
        }
        body.appendChild(top);

        const titleBtn = document.createElement("button");
        titleBtn.type = "button";
        titleBtn.className = "wt-focus-title-btn";
        titleBtn.textContent = task.text;
        titleBtn.title = "Open full progress summary and history";
        titleBtn.addEventListener("click", () => openTaskDrawer(job.id, task.id));
        body.appendChild(titleBtn);

        const summaryTxt = (task.outstanding_summary || "").trim();
        if (summaryTxt && summaryTxt !== task.text) {
          const p = document.createElement("p");
          p.className = "wt-focus-summary";
          p.textContent = summaryTxt;
          body.appendChild(p);
        }

        const actionsRow = document.createElement("div");
        actionsRow.className = "wt-focus-actions";
        const taskActions = Array.isArray(task.actions) ? task.actions : [];
        taskActions.forEach((act, idx) => {
          const el = buildTaskActionElement(act, job, task, { primary: idx === 0 });
          if (el) actionsRow.appendChild(el);
        });

        const histBtn = document.createElement("button");
        histBtn.type = "button";
        histBtn.className = "btn btn-text btn-xs";
        const hCount = Array.isArray(task.history) ? task.history.length : 0;
        histBtn.textContent = hCount > 0 ? `Progress (${hCount}) ›` : "Progress ›";
        histBtn.addEventListener("click", () => openTaskDrawer(job.id, task.id));
        actionsRow.appendChild(histBtn);

        const jetskiBtn = document.createElement("button");
        jetskiBtn.type = "button";
        jetskiBtn.className = "btn btn-outlined btn-xs";
        jetskiBtn.textContent = isJetskiSidecar() ? "Talk to Jetski" : "Copy prompt";
        jetskiBtn.addEventListener("click", () => sendToJetskiForJobOrTask({ job, task, mode: "linked" }));
        actionsRow.appendChild(jetskiBtn);

        body.appendChild(actionsRow);
        item.appendChild(checkCol);
        item.appendChild(body);
        list.appendChild(item);
      });

      sec.appendChild(list);
      els.wtFocusContainer.appendChild(sec);
    });

    if (wt.deskScope === "active" && otherDeskActiveCount > 0 && !q) {
      const activeDesk = getActiveDesk();
      const deskNote = document.createElement("div");
      deskNote.className = "wt-focus-footer-note";
      const txt = document.createElement("span");
      txt.textContent = `${otherDeskActiveCount} active job${otherDeskActiveCount === 1 ? "" : "s"} on other desks ${otherDeskActiveCount === 1 ? "is" : "are"} hidden in ${activeDesk ? formatDeskShortTag(activeDesk) : "active desk"} view.`;
      const showAllBtn = document.createElement("button");
      showAllBtn.type = "button";
      showAllBtn.className = "btn btn-text btn-xs";
      showAllBtn.textContent = "Show all desks";
      showAllBtn.addEventListener("click", () => setWorkTrackerDeskScope("all"));
      deskNote.appendChild(txt);
      deskNote.appendChild(showAllBtn);
      els.wtFocusContainer.appendChild(deskNote);
    }

    if (pausedJobs.length > 0 && !q) {
      const note = document.createElement("div");
      note.className = "wt-focus-footer-note";
      const names = pausedJobs.map((j) => j.title).join(", ");
      const txt = document.createElement("span");
      txt.textContent = `${pausedJobs.length} paused job hidden from Focus queue (${names}).`;
      const showBtn = document.createElement("button");
      showBtn.type = "button";
      showBtn.className = "btn btn-text btn-xs";
      showBtn.textContent = "View paused jobs";
      showBtn.addEventListener("click", () => {
        state.workTracker.statusFilter = "paused";
        setWorkTrackerViewMode("jobs");
      });
      note.appendChild(txt);
      note.appendChild(showBtn);
      els.wtFocusContainer.appendChild(note);
    }
  }

  function syncWorkTrackerFilterChips() {
    const cur = state.workTracker.statusFilter;
    [els.wtFilterActive, els.wtFilterPaused, els.wtFilterClosed, els.wtFilterAll].forEach((btn) => {
      if (!btn) return;
      btn.classList.toggle("is-selected", btn.dataset.wtFilter === cur);
    });
  }

  function renderWorkTracker() {
    if (!els.wtSection) return;
    const wt = state.workTracker;
    const sum = wt.summary || {};
    const allJobs = wt.jobs || [];
    const activeDesk = getActiveDesk();
    const hasMultiDesks = (state.desks || []).length > 1;
    const scope = wt.deskScope === "all" ? "all" : "active";
    const scopedJobs =
      scope === "active" && activeDesk
        ? allJobs.filter((j) => resolveJobDeskInfo(j).matchesActive)
        : allJobs;
    const otherDeskActiveCount = activeDesk
      ? allJobs.filter((j) => j.status === "active" && !resolveJobDeskInfo(j).matchesActive).length
      : 0;

    if (els.wtScopeDeskLabel) {
      els.wtScopeDeskLabel.textContent = activeDesk ? formatDeskShortTag(activeDesk) : "Active desk";
    }
    if (els.wtScopeDesk) {
      els.wtScopeDesk.classList.toggle("is-active", scope === "active");
      els.wtScopeDesk.title = activeDesk
        ? `Show ${activeDesk.short_label} and global Hub jobs`
        : "Show active desk jobs";
    }
    if (els.wtScopeAll) {
      els.wtScopeAll.classList.toggle("is-active", scope === "all");
    }
    if (els.wtSectionHint) {
      if (scope === "active" && activeDesk) {
        const otherBit =
          otherDeskActiveCount > 0
            ? ` · ${otherDeskActiveCount} active job${otherDeskActiveCount === 1 ? "" : "s"} on other desks`
            : "";
        const deskDesc = activeDesk.branch
          ? `${formatDeskShortTag(activeDesk)} (${activeDesk.branch})`
          : (activeDesk.short_label || formatDeskShortTag(activeDesk));
        els.wtSectionHint.textContent = `Showing ${deskDesc} and global Hub workstreams${otherBit}`;
      } else if (hasMultiDesks && activeDesk) {
        els.wtSectionHint.textContent = `Showing all desks (${formatDeskShortTag(activeDesk)} is active) · click another desk pill to switch`;
      } else {
        els.wtSectionHint.textContent =
          "Prioritize open steps in Focus queue, or switch to By job for full checklists";
      }
    }

    const scopedActiveJobs = scopedJobs.filter((j) => j.status === "active");
    const scopedPausedJobs = scopedJobs.filter((j) => j.status === "paused");
    const scopedClosedJobs = scopedJobs.filter((j) => j.status === "closed");
    const activeOpenTasks = scopedActiveJobs.reduce(
      (acc, j) => acc + (j.tasks || []).filter((t) => !t.done).length,
      0
    );

    els.wtKpiActive.textContent = String(scopedActiveJobs.length);
    els.wtKpiOpenTasks.textContent = String(activeOpenTasks);
    els.wtKpiPaused.textContent = String(scopedPausedJobs.length);
    els.wtKpiClosed.textContent = String(scopedClosedJobs.length);

    if (els.wtFocusCount) els.wtFocusCount.textContent = String(activeOpenTasks);
    if (els.wtJobsCount) els.wtJobsCount.textContent = String(scopedActiveJobs.length);
    if (els.wtViewFocus) els.wtViewFocus.classList.toggle("is-active", wt.viewMode === "focus");
    if (els.wtViewJobs) els.wtViewJobs.classList.toggle("is-active", wt.viewMode === "jobs");

    els.wtCountActive.textContent = String(scopedActiveJobs.length);
    els.wtCountPaused.textContent = String(scopedPausedJobs.length);
    els.wtCountClosed.textContent = String(scopedClosedJobs.length);
    els.wtCountAll.textContent = String(scopedJobs.length);

    const openQueue = Number(sum.course_queue_open || 0);
    if (openQueue > 0) {
      els.wtLiveQueuePill.textContent = `${openQueue} open course Review Queue item${openQueue === 1 ? "" : "s"}`;
      els.wtLiveQueuePill.classList.remove("hidden");
    } else {
      els.wtLiveQueuePill.classList.add("hidden");
    }

    syncWorkTrackerFilterChips();

    const q = state.searchQuery.trim().toLowerCase();
    const isFocus = wt.viewMode === "focus";
    if (els.wtFocusContainer) els.wtFocusContainer.classList.toggle("hidden", !isFocus);
    if (els.wtJobsFiltersWrap) els.wtJobsFiltersWrap.classList.toggle("hidden", isFocus);
    if (els.wtJobsGrid) els.wtJobsGrid.classList.toggle("hidden", isFocus);

    if (isFocus) {
      els.wtEmpty.classList.add("hidden");
      renderFocusQueue(q, scopedJobs, otherDeskActiveCount);
      return;
    }

    const filtered = scopedJobs.filter((job) => {
      if (wt.statusFilter !== "all" && job.status !== wt.statusFilter) return false;
      if (!q) return true;
      const inTitle = (job.title || "").toLowerCase().includes(q);
      const inNotes = (job.notes || "").toLowerCase().includes(q);
      const inCode = (job.course_code || "").toLowerCase().includes(q);
      const inTasks = Array.isArray(job.tasks) && job.tasks.some((t) => (t.text || "").toLowerCase().includes(q));
      return inTitle || inNotes || inCode || inTasks;
    });

    els.wtJobsGrid.innerHTML = "";
    if (filtered.length === 0) {
      els.wtEmpty.classList.remove("hidden");
      if (q) {
        els.wtEmptyTitle.textContent = "No matching jobs or tasks";
        els.wtEmptyText.textContent = `No tracked jobs matched "${state.searchQuery}" in this filter.`;
      } else if (wt.statusFilter === "closed") {
        els.wtEmptyTitle.textContent = "No closed jobs yet";
        els.wtEmptyText.textContent = "Finished workstreams appear here once you select Close job.";
      } else if (wt.statusFilter === "paused") {
        els.wtEmptyTitle.textContent = "No paused jobs";
        els.wtEmptyText.textContent = "Paused or waiting workstreams appear here when you select Pause on an active job.";
      } else {
        els.wtEmptyTitle.textContent = "No active jobs";
        els.wtEmptyText.textContent = "Add a new job to track a course, sheet, or tool workstream.";
      }
      return;
    }

    els.wtEmpty.classList.add("hidden");

    filtered.forEach((job) => {
      const card = document.createElement("article");
      card.className = `wt-job-card is-${job.status}`;
      card.dataset.jobId = job.id;

      const tasks = Array.isArray(job.tasks) ? job.tasks : [];
      const openTasks = tasks.filter((t) => !t.done);
      const doneTasks = tasks.filter((t) => t.done);
      const totalCount = tasks.length;
      const doneCount = doneTasks.length;
      const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : (job.status === "closed" ? 100 : 0);
      const showCompleted = wt.expandedCompleted.has(job.id) || doneTasks.length <= 2 || openTasks.length === 0;
      const linkedCourse = job.course_code ? getCourse(job.course_code) : null;
      const deskInfo = resolveJobDeskInfo(job);
      const live = job.live_signals || null;

      // Top badges & edit/delete controls
      const topRow = document.createElement("div");
      topRow.className = "wt-job-top";
      topRow.innerHTML = `
        <div class="wt-job-badges">
          <span class="wt-pill wt-pill--cat">${escapeHtml(WT_CATEGORY_LABELS[job.category] || "Workstream")}</span>
          <span class="wt-pill wt-pill--${escapeHtml(job.status)}">${escapeHtml(WT_STATUS_LABELS[job.status] || job.status)}</span>
        </div>
        <div class="wt-job-top-actions">
          <button class="wt-icon-sm" type="button" data-wt-action="edit" title="Edit job details" aria-label="Edit job">
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25Zm17.71-10.21a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83Z"/></svg>
          </button>
          <button class="wt-icon-sm wt-icon-sm--danger" type="button" data-wt-action="delete" title="Delete job" aria-label="Delete job">
            <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12ZM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4Z"/></svg>
          </button>
        </div>
      `;
      const badgesWrap = topRow.querySelector(".wt-job-badges");
      const jobDeskPill = buildDeskPillEl(deskInfo);
      if (badgesWrap && jobDeskPill) badgesWrap.appendChild(jobDeskPill);
      card.appendChild(topRow);

      const titleEl = document.createElement("h3");
      titleEl.className = "wt-job-title";
      titleEl.textContent = job.title;
      card.appendChild(titleEl);

      if (job.notes) {
        const notesEl = document.createElement("p");
        notesEl.className = "wt-job-notes";
        notesEl.textContent = job.notes;
        card.appendChild(notesEl);
      }

      // Progress bar
      if (totalCount > 0) {
        const prog = document.createElement("div");
        prog.className = "wt-progress-block";
        prog.innerHTML = `
          <div class="wt-progress-meta">
            <span>${doneCount} of ${totalCount} task${totalCount === 1 ? "" : "s"} done</span>
            <span>${pct}%</span>
          </div>
          <div class="wt-progress-track">
            <div class="wt-progress-fill${pct === 100 ? " is-complete" : ""}" style="width: ${pct}%"></div>
          </div>
        `;
        card.appendChild(prog);
      }

      // Live course signals + quick links
      const signalsRow = document.createElement("div");
      signalsRow.className = "wt-signals-row";

      if (linkedCourse) {
        const openCourseBtn = document.createElement("button");
        openCourseBtn.type = "button";
        openCourseBtn.className = "wt-signal-chip";
        openCourseBtn.textContent = linkedCourse.entry_type === "learning_path" ? "Open in Hub" : "Open course";
        openCourseBtn.addEventListener("click", () => openCourse(linkedCourse.code, linkedCourse.default_page));
        signalsRow.appendChild(openCourseBtn);

        if (live && live.blueprint_has_scan) {
          const bpBtn = document.createElement("button");
          bpBtn.type = "button";
          const bpPending = Number(live.blueprint_pending || 0);
          bpBtn.className = `wt-signal-chip ${bpPending > 0 ? "wt-signal-chip--warn" : "wt-signal-chip--ok"}`;
          bpBtn.textContent = bpPending > 0
            ? `Blueprint: ${bpPending} pending`
            : `Blueprint: ${live.blueprint_passed || 0} passed`;
          bpBtn.addEventListener("click", () => {
            openBlueprintPage(linkedCourse.code, { statusFilter: bpPending > 0 ? "pending" : "all" });
          });
          signalsRow.appendChild(bpBtn);
        }

        if (live && Number(live.review_open || 0) > 0) {
          const rqBtn = document.createElement("button");
          rqBtn.type = "button";
          rqBtn.className = "wt-signal-chip wt-signal-chip--warn";
          rqBtn.textContent = `Review queue: ${live.review_open} open`;
          rqBtn.addEventListener("click", () => {
            openCourse(linkedCourse.code, linkedCourse.default_page);
            setTimeout(() => setReviewDrawerOpen(true, { announce: false }), 180);
          });
          signalsRow.appendChild(rqBtn);
        }
      } else if (job.course_code && deskInfo.kind === "other_desk" && deskInfo.deskPath) {
        const switchOpenBtn = document.createElement("button");
        switchOpenBtn.type = "button";
        switchOpenBtn.className = "wt-signal-chip";
        switchOpenBtn.textContent = `Switch to ${deskInfo.shortTag} & open`;
        switchOpenBtn.addEventListener("click", async () => {
          await switchActiveDesk(deskInfo.deskPath);
          const switchedCourse = getCourse(job.course_code);
          if (switchedCourse) openCourse(switchedCourse.code, switchedCourse.default_page);
        });
        signalsRow.appendChild(switchOpenBtn);
      }

      if (isJetskiSidecar() && job.conversation_id) {
        const chatChip = document.createElement("button");
        chatChip.type = "button";
        chatChip.className = "wt-signal-chip";
        chatChip.textContent = "Open linked chat";
        chatChip.title = "Open this job's Jetski chat side by side";
        chatChip.addEventListener("click", () => {
          openChatSplitBesideHub(job.conversation_id);
        });
        signalsRow.appendChild(chatChip);
      }

      (Array.isArray(job.links) ? job.links : []).forEach((lnk) => {
        if (!lnk || !lnk.url) return;
        const a = document.createElement("a");
        a.className = "wt-signal-chip";
        a.href = lnk.url;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = `${lnk.label || lnk.url} ↗`;
        signalsRow.appendChild(a);
      });

      if (signalsRow.childElementCount > 0) {
        card.appendChild(signalsRow);
      }

      // Interactive task checklist (checkbox toggles done; clicking task opens Progress & History drawer)
      const list = document.createElement("ul");
      list.className = "wt-task-list";

      const renderTaskRow = (task) => {
        const li = document.createElement("li");
        li.className = `wt-task-item${task.done ? " is-done" : ""}`;

        const mainWrap = document.createElement("div");
        mainWrap.className = "wt-task-main";

        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.className = "wt-task-checkbox";
        cb.checked = Boolean(task.done);
        cb.setAttribute("aria-label", `Mark "${task.text}" ${task.done ? "not done" : "complete"}`);
        cb.addEventListener("change", () => handleToggleTask(job.id, task.id, cb.checked));

        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "wt-task-open-btn";
        openBtn.title = "Click to view progress summary, history, and resume or close options";
        const textSpan = document.createElement("span");
        textSpan.className = "wt-task-text";
        textSpan.textContent = task.text;
        openBtn.appendChild(textSpan);

        const metaRow = document.createElement("span");
        metaRow.className = "wt-task-meta-row";
        const tState = task.done ? "done" : (task.state || "not_started");
        if (tState === "in_progress" || tState === "waiting" || tState === "done") {
          const stPill = document.createElement("span");
          stPill.className = `wt-task-state-pill wt-task-state-pill--${tState}`;
          stPill.textContent = WT_TASK_STATE_LABELS[tState] || tState;
          metaRow.appendChild(stPill);
        }
        const histCount = Array.isArray(task.history) ? task.history.length : 0;
        const hintSpan = document.createElement("span");
        hintSpan.className = "wt-task-history-hint";
        hintSpan.textContent = histCount > 0
          ? `${histCount} update${histCount === 1 ? "" : "s"} · Progress ›`
          : "View progress ›";
        metaRow.appendChild(hintSpan);
        openBtn.appendChild(metaRow);

        openBtn.addEventListener("click", () => openTaskDrawer(job.id, task.id));

        mainWrap.appendChild(cb);
        mainWrap.appendChild(openBtn);

        const rowActions = document.createElement("div");
        rowActions.className = "wt-task-actions";

        if (!task.done && job.status !== "closed") {
          const taskPromptBtn = document.createElement("button");
          taskPromptBtn.type = "button";
          taskPromptBtn.className = "wt-task-jetski-btn";
          taskPromptBtn.title = isJetskiSidecar()
            ? "Talk to Jetski about this task"
            : "Copy Jetski prompt for this task";
          taskPromptBtn.setAttribute("aria-label", `${taskPromptBtn.title}: ${task.text}`);
          const chatIconSvg =
            '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2Zm0 14H5.17L4 17.17V4h16v12Z"/></svg>';
          const checkSvg =
            '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17Z"/></svg>';
          taskPromptBtn.innerHTML = chatIconSvg;
          taskPromptBtn.addEventListener("click", async (ev) => {
            ev.stopPropagation();
            const ok = await sendToJetskiForJobOrTask({ job, task, mode: "linked" });
            if (ok) {
              flashButtonCopied(taskPromptBtn, checkSvg, chatIconSvg);
            }
          });
          rowActions.appendChild(taskPromptBtn);
        }

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "wt-task-del-btn";
        delBtn.title = "Remove task";
        delBtn.setAttribute("aria-label", "Remove task");
        delBtn.textContent = "×";
        delBtn.addEventListener("click", () => handleDeleteTask(job.id, task.id));
        rowActions.appendChild(delBtn);

        li.appendChild(mainWrap);
        li.appendChild(rowActions);
        list.appendChild(li);
      };

      openTasks.forEach(renderTaskRow);
      if (showCompleted) {
        doneTasks.forEach(renderTaskRow);
      }
      if (list.childElementCount > 0) {
        card.appendChild(list);
      }

      if (doneTasks.length > 2 && openTasks.length > 0) {
        const toggleDoneBtn = document.createElement("button");
        toggleDoneBtn.type = "button";
        toggleDoneBtn.className = "wt-toggle-done-btn";
        toggleDoneBtn.textContent = showCompleted
          ? `Hide ${doneTasks.length} completed tasks`
          : `Show ${doneTasks.length} completed tasks`;
        toggleDoneBtn.addEventListener("click", () => {
          if (wt.expandedCompleted.has(job.id)) wt.expandedCompleted.delete(job.id);
          else wt.expandedCompleted.add(job.id);
          renderWorkTracker();
        });
        card.appendChild(toggleDoneBtn);
      }

      // Quick inline add-task bar (on active / paused jobs)
      if (job.status !== "closed") {
        const addForm = document.createElement("form");
        addForm.className = "wt-add-task-form";
        const inp = document.createElement("input");
        inp.type = "text";
        inp.className = "wt-add-task-input";
        inp.maxLength = 300;
        inp.placeholder = "Add a next step…";
        inp.setAttribute("aria-label", `Add task to ${job.title}`);
        const addBtn = document.createElement("button");
        addBtn.type = "submit";
        addBtn.className = "btn btn-outlined btn-xs";
        addBtn.textContent = "Add";
        addForm.appendChild(inp);
        addForm.appendChild(addBtn);
        addForm.addEventListener("submit", async (e) => {
          e.preventDefault();
          const val = inp.value.trim();
          if (!val) return;
          inp.disabled = true;
          addBtn.disabled = true;
          const ok = await handleAddTask(job.id, val);
          if (ok) inp.value = "";
          inp.disabled = false;
          addBtn.disabled = false;
        });
        card.appendChild(addForm);
      }

      // Footer actions (Close / Pause / Resume / Reopen)
      const footer = document.createElement("div");
      footer.className = "wt-job-footer";

      const meta = document.createElement("span");
      meta.className = "wt-job-footer-meta";
      if (job.status === "closed" && job.closed_at) {
        meta.textContent = `Closed ${formatShortDate(job.closed_at)}`;
      } else if (openTasks.length === 0 && totalCount > 0) {
        meta.textContent = "All checklist tasks done — ready to close";
      } else {
        meta.textContent = `${openTasks.length} task${openTasks.length === 1 ? "" : "s"} left`;
      }
      footer.appendChild(meta);

      const acts = document.createElement("div");
      acts.className = "wt-job-footer-actions";

      if (job.status === "active" || job.status === "paused") {
        const jetskiBtn = document.createElement("button");
        jetskiBtn.type = "button";
        jetskiBtn.className = "btn btn-xs wt-jetski-btn";
        const inSidecar = isJetskiSidecar();
        jetskiBtn.title = inSidecar
          ? "Talk to Jetski about this job side by side"
          : "Copy a compact prompt to continue this job in Jetski";
        const defaultBtnHtml = inSidecar
          ? '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2Zm0 14H5.17L4 17.17V4h16v12Z"/></svg><span>Talk to Jetski</span>'
          : '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M20 2H4a2 2 0 0 0-2 2v18l4-4h14a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2Zm0 14H5.17L4 17.17V4h16v12Z"/></svg><span>Continue in Jetski</span>';
        const doneBtnHtml = inSidecar
          ? '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17Z"/></svg><span>Sent</span>'
          : '<svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17Z"/></svg><span>Copied</span>';
        jetskiBtn.innerHTML = defaultBtnHtml;
        jetskiBtn.addEventListener("click", async () => {
          const ok = await sendToJetskiForJobOrTask({ job, mode: "linked" });
          if (ok) {
            flashButtonCopied(jetskiBtn, doneBtnHtml, defaultBtnHtml);
          }
        });
        acts.appendChild(jetskiBtn);
      }

      if (job.status === "active") {
        const pauseBtn = document.createElement("button");
        pauseBtn.type = "button";
        pauseBtn.className = "btn btn-outlined btn-xs";
        pauseBtn.textContent = "Pause";
        pauseBtn.addEventListener("click", () => handleJobStatusChange(job.id, "paused"));

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "btn btn-tonal btn-xs";
        closeBtn.textContent = "Close job";
        closeBtn.addEventListener("click", () => handleJobStatusChange(job.id, "closed"));

        acts.appendChild(pauseBtn);
        acts.appendChild(closeBtn);
      } else if (job.status === "paused") {
        const resumeBtn = document.createElement("button");
        resumeBtn.type = "button";
        resumeBtn.className = "btn btn-tonal btn-xs";
        resumeBtn.textContent = "Resume";
        resumeBtn.addEventListener("click", () => handleJobStatusChange(job.id, "active"));

        const closeBtn = document.createElement("button");
        closeBtn.type = "button";
        closeBtn.className = "btn btn-outlined btn-xs";
        closeBtn.textContent = "Close job";
        closeBtn.addEventListener("click", () => handleJobStatusChange(job.id, "closed"));

        acts.appendChild(resumeBtn);
        acts.appendChild(closeBtn);
      } else {
        const reopenBtn = document.createElement("button");
        reopenBtn.type = "button";
        reopenBtn.className = "btn btn-outlined btn-xs";
        reopenBtn.textContent = "Reopen job";
        reopenBtn.addEventListener("click", () => handleJobStatusChange(job.id, "active"));
        acts.appendChild(reopenBtn);
      }

      footer.appendChild(acts);
      card.appendChild(footer);

      // Wire top edit/delete buttons
      topRow.querySelector('[data-wt-action="edit"]').addEventListener("click", () => openJobModal(job));
      topRow.querySelector('[data-wt-action="delete"]').addEventListener("click", () => handleDeleteJob(job.id, job.title));

      els.wtJobsGrid.appendChild(card);
    });
  }

  function populateJobCourseSelect(selectedCode = "") {
    if (!els.jobCourseSelect) return;
    els.jobCourseSelect.innerHTML = '<option value="">None (standalone workstream)</option>';
    state.courses.forEach((c) => {
      const opt = document.createElement("option");
      opt.value = c.code;
      const prefix = c.entry_type === "learning_path" ? "[Path] " : `[${c.display_code || c.code}] `;
      opt.textContent = `${prefix}${c.title}`;
      els.jobCourseSelect.appendChild(opt);
    });
    els.jobCourseSelect.value = selectedCode || "";
  }

  function openJobModal(job = null) {
    state.workTracker.editingJobId = job ? job.id : null;
    els.jobModalTitle.textContent = job ? "Edit job" : "New job";
    els.jobSaveBtn.textContent = job ? "Save changes" : "Create job";
    els.jobModalError.textContent = "";
    els.jobModalError.classList.add("hidden");

    populateJobCourseSelect(job ? job.course_code : "");
    els.jobTitleInput.value = job ? (job.title || "") : "";
    els.jobCategorySelect.value = job ? (job.category || "other") : "course";
    els.jobStatusSelect.value = job ? (job.status || "active") : "active";
    els.jobNotesInput.value = job ? (job.notes || "") : "";

    const links = job && Array.isArray(job.links) ? job.links : [];
    els.jobLink1Label.value = links[0] ? (links[0].label || "") : "";
    els.jobLink1Url.value = links[0] ? (links[0].url || "") : "";
    els.jobLink2Label.value = links[1] ? (links[1].label || "") : "";
    els.jobLink2Url.value = links[1] ? (links[1].url || "") : "";

    els.jobTasksInput.value = "";
    els.jobTasksWrap.classList.toggle("hidden", Boolean(job));

    els.jobModal.classList.remove("hidden");
    setTimeout(() => els.jobTitleInput.focus(), 30);
  }

  function closeJobModal() {
    els.jobModal.classList.add("hidden");
    state.workTracker.editingJobId = null;
  }

  async function saveJobModal(e) {
    e.preventDefault();
    const title = els.jobTitleInput.value.trim();
    if (!title) {
      els.jobModalError.textContent = "Please enter a job title.";
      els.jobModalError.classList.remove("hidden");
      return;
    }

    const links = [];
    if (els.jobLink1Url.value.trim()) {
      links.push({ label: els.jobLink1Label.value.trim(), url: els.jobLink1Url.value.trim() });
    }
    if (els.jobLink2Url.value.trim()) {
      links.push({ label: els.jobLink2Label.value.trim(), url: els.jobLink2Url.value.trim() });
    }

    const payload = {
      title,
      category: els.jobCategorySelect.value,
      status: els.jobStatusSelect.value,
      course_code: els.jobCourseSelect.value,
      notes: els.jobNotesInput.value.trim(),
      links,
    };

    const editingId = state.workTracker.editingJobId;
    if (!editingId) {
      const rawLines = els.jobTasksInput.value
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      payload.tasks = rawLines;
    }

    els.jobSaveBtn.disabled = true;
    try {
      const url = editingId ? `/api/work-tracker/jobs/${encodeURIComponent(editingId)}` : "/api/work-tracker/jobs";
      const resp = await fetch(url, {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      applyWorkTrackerPayload(data.tracker);
      if (payload.status !== state.workTracker.statusFilter && state.workTracker.statusFilter !== "all") {
        state.workTracker.statusFilter = payload.status;
        renderWorkTracker();
      }
      closeJobModal();
      showToast(editingId ? "Job updated" : "Job added to dashboard");
    } catch (err) {
      els.jobModalError.textContent = err.message || "Could not save job.";
      els.jobModalError.classList.remove("hidden");
    } finally {
      els.jobSaveBtn.disabled = false;
    }
  }

  async function handleJobStatusChange(jobId, newStatus) {
    try {
      const resp = await fetch(`/api/work-tracker/jobs/${encodeURIComponent(jobId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      applyWorkTrackerPayload(data.tracker);
      const msg =
        newStatus === "closed"
          ? "Job closed — view anytime under Closed"
          : newStatus === "paused"
            ? "Job paused — view anytime under Paused"
            : "Job moved back to Active";
      showToast(msg);
    } catch (err) {
      showToast(`Could not update job: ${err.message}`);
    }
  }

  async function handleDeleteJob(jobId, title) {
    if (!window.confirm(`Delete "${title || "this job"}" and its checklist from the dashboard?`)) return;
    try {
      const resp = await fetch(`/api/work-tracker/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      applyWorkTrackerPayload(data.tracker);
      showToast("Job deleted");
    } catch (err) {
      showToast(`Could not delete job: ${err.message}`);
    }
  }

  async function handleAddTask(jobId, text) {
    try {
      const resp = await fetch(`/api/work-tracker/jobs/${encodeURIComponent(jobId)}/tasks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      applyWorkTrackerPayload(data.tracker);
      return true;
    } catch (err) {
      showToast(`Could not add task: ${err.message}`);
      return false;
    }
  }

  async function handleToggleTask(jobId, taskId, done) {
    try {
      const resp = await fetch(
        `/api/work-tracker/jobs/${encodeURIComponent(jobId)}/tasks/${encodeURIComponent(taskId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ done }),
        }
      );
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      applyWorkTrackerPayload(data.tracker);
    } catch (err) {
      showToast(`Could not update task: ${err.message}`);
    }
  }

  async function handleDeleteTask(jobId, taskId) {
    try {
      const resp = await fetch(
        `/api/work-tracker/jobs/${encodeURIComponent(jobId)}/tasks/${encodeURIComponent(taskId)}`,
        { method: "DELETE" }
      );
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      if (
        state.workTracker.activeDrawer &&
        state.workTracker.activeDrawer.jobId === jobId &&
        state.workTracker.activeDrawer.taskId === taskId
      ) {
        closeTaskDrawer();
      }
      applyWorkTrackerPayload(data.tracker);
    } catch (err) {
      showToast(`Could not remove task: ${err.message}`);
    }
  }

  function getActiveDrawerPair() {
    const ad = state.workTracker.activeDrawer;
    if (!ad) return null;
    const job = (state.workTracker.jobs || []).find((j) => j.id === ad.jobId);
    if (!job) return null;
    const task = (job.tasks || []).find((t) => t.id === ad.taskId);
    if (!task) return null;
    return { job, task };
  }

  function openTaskDrawer(jobId, taskId) {
    state.workTracker.activeDrawer = { jobId, taskId };
    els.tdJetskiInput.value = "";
    els.tdNoteInput.value = "";
    els.tdSummaryStatus.textContent = "";
    renderTaskDrawer({ preserveInputs: false });
    els.taskDrawerBackdrop.classList.remove("hidden");
  }

  function closeTaskDrawer() {
    state.workTracker.activeDrawer = null;
    els.taskDrawerBackdrop.classList.add("hidden");
  }

  function renderTaskDrawer({ preserveInputs = false } = {}) {
    const pair = getActiveDrawerPair();
    if (!pair) {
      closeTaskDrawer();
      return;
    }
    const { job, task } = pair;
    const inSidecar = isJetskiSidecar();
    const linkedConvId = task.conversation_id || job.conversation_id || "";
    const hasCurrentConv = Boolean(inSidecar && window.sidecar && window.sidecar.conversationId);

    els.tdJobBadge.className = `wt-pill wt-pill--${job.status}`;
    els.tdJobBadge.textContent = WT_STATUS_LABELS[job.status] || job.status;
    els.tdJobTitle.textContent = job.title;
    els.tdTaskTitle.textContent = task.text;

    const tState = task.done ? "done" : (task.state || "not_started");
    els.tdStateSelect.value = tState;
    els.tdToggleDoneBtn.textContent = task.done ? "Reopen task" : "Mark complete";

    // Direct 1-click task actions inside drawer
    const taskActions = Array.isArray(task.actions) ? task.actions : [];
    if (els.tdActionsCard && els.tdActionsList) {
      els.tdActionsList.innerHTML = "";
      if (taskActions.length > 0) {
        taskActions.forEach((act, idx) => {
          const el = buildTaskActionElement(act, job, task, { primary: idx === 0 });
          if (el) els.tdActionsList.appendChild(el);
        });
        els.tdActionsCard.classList.remove("hidden");
      } else {
        els.tdActionsCard.classList.add("hidden");
      }
    }

    // Talk to Jetski card
    if (inSidecar) {
      els.tdStandaloneHint.classList.add("hidden");
      els.tdJetskiNewBtn.classList.remove("hidden");
      els.tdJetskiOpenBtn.classList.toggle("hidden", !linkedConvId);
      els.tdJetskiCurrentBtn.classList.toggle("hidden", !hasCurrentConv || window.sidecar.conversationId === linkedConvId);
      if (linkedConvId) {
        els.tdChatStatus.textContent = "Linked chat ready — opens side by side";
        els.tdJetskiSendBtn.textContent = "Send to linked chat";
      } else {
        els.tdChatStatus.textContent = "Starts a linked chat beside CLS ID Hub";
        els.tdJetskiSendBtn.textContent = "Start chat in Jetski";
      }
    } else {
      els.tdStandaloneHint.classList.remove("hidden");
      els.tdJetskiOpenBtn.classList.add("hidden");
      els.tdJetskiCurrentBtn.classList.add("hidden");
      els.tdJetskiNewBtn.classList.add("hidden");
      els.tdChatStatus.textContent = "Standalone browser tab";
      els.tdJetskiSendBtn.textContent = "Copy Jetski prompt";
    }

    if (!preserveInputs) {
      els.tdCompletedInput.value = task.completed_summary || "";
      els.tdOutstandingInput.value = task.outstanding_summary || "";
    }

    // Progress history timeline (newest first)
    const hist = Array.isArray(task.history) ? [...task.history].reverse() : [];
    els.tdHistoryCount.textContent = `${hist.length} update${hist.length === 1 ? "" : "s"}`;
    els.tdHistoryList.innerHTML = "";
    if (hist.length === 0) {
      const emptyLi = document.createElement("li");
      emptyLi.className = "td-history-item";
      emptyLi.textContent = "No history logged yet. Add a progress note above or talk to Jetski to start tracking.";
      els.tdHistoryList.appendChild(emptyLi);
    } else {
      hist.forEach((entry) => {
        const li = document.createElement("li");
        li.className = "td-history-item";
        const dot = document.createElement("span");
        dot.className = `td-history-dot td-history-dot--${entry.kind || "progress"}`;
        const meta = document.createElement("div");
        meta.className = "td-history-meta";
        const authorBadge = document.createElement("span");
        authorBadge.className = `td-author-pill td-author-pill--${entry.author || "system"}`;
        authorBadge.textContent = WT_AUTHOR_LABELS[entry.author] || "Tracker";
        const ts = document.createElement("span");
        ts.textContent = formatShortDateTime(entry.timestamp);
        meta.appendChild(authorBadge);
        meta.appendChild(ts);
        const body = document.createElement("p");
        body.className = "td-history-text";
        body.textContent = entry.summary || "";
        li.appendChild(dot);
        li.appendChild(meta);
        li.appendChild(body);
        els.tdHistoryList.appendChild(li);
      });
    }

    // Clear parent job guidance & close / resume controls
    const tasks = Array.isArray(job.tasks) ? job.tasks : [];
    const openCount = tasks.filter((t) => !t.done).length;
    if (job.status === "closed") {
      els.tdJobGuidance.textContent = "This job is closed. Click Reopen job anytime to move it back to Active.";
      els.tdJobPauseBtn.classList.add("hidden");
      els.tdJobCloseBtn.textContent = "Reopen job";
    } else if (job.status === "paused") {
      els.tdJobGuidance.textContent = `This job is paused with ${openCount} open task${openCount === 1 ? "" : "s"}. Click Resume job to move it back to Active, or Close job if it is no longer needed.`;
      els.tdJobPauseBtn.classList.remove("hidden");
      els.tdJobPauseBtn.textContent = "Resume job";
      els.tdJobCloseBtn.textContent = "Close job";
    } else if (openCount === 0) {
      els.tdJobGuidance.textContent = `All ${tasks.length} tasks on "${job.title}" are complete — ready to close.`;
      els.tdJobPauseBtn.classList.remove("hidden");
      els.tdJobPauseBtn.textContent = "Pause job";
      els.tdJobCloseBtn.textContent = "Close job";
    } else {
      els.tdJobGuidance.textContent = `${openCount} of ${tasks.length} task${tasks.length === 1 ? "" : "s"} still open on "${job.title}". Finish remaining tasks to close, or pause to set aside for later.`;
      els.tdJobPauseBtn.classList.remove("hidden");
      els.tdJobPauseBtn.textContent = "Pause job";
      els.tdJobCloseBtn.textContent = "Close job";
    }
  }

  async function handleUpdateTaskFields(jobId, taskId, patchPayload, toastMsg = "") {
    try {
      const resp = await fetch(
        `/api/work-tracker/jobs/${encodeURIComponent(jobId)}/tasks/${encodeURIComponent(taskId)}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patchPayload),
        }
      );
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      applyWorkTrackerPayload(data.tracker);
      if (toastMsg) showToast(toastMsg);
      return true;
    } catch (err) {
      showToast(`Could not update task: ${err.message}`);
      return false;
    }
  }

  async function handleAddTaskHistoryNote(jobId, taskId, summary) {
    try {
      const resp = await fetch(
        `/api/work-tracker/jobs/${encodeURIComponent(jobId)}/tasks/${encodeURIComponent(taskId)}/history`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ summary, author: "user", kind: "progress" }),
        }
      );
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      applyWorkTrackerPayload(data.tracker);
      showToast("Progress note logged");
      return true;
    } catch (err) {
      showToast(`Could not log note: ${err.message}`);
      return false;
    }
  }

  /* ==================== SPLIT-SCREEN GOOGLE DOCS COMPARE MODAL ==================== */
  function closeGdocsCompareModal() {
    state.workTracker.gdocsCompare = null;
    if (els.gdocsCompareModal) els.gdocsCompareModal.classList.add("hidden");
  }

  function renderGdocsCompareTable() {
    const ctx = state.workTracker.gdocsCompare;
    if (!ctx || !ctx.data || !els.gcmpTbody) return;
    const rows = Array.isArray(ctx.data.rows) ? ctx.data.rows : [];
    const diffOnly = Boolean(els.gcmpDiffOnly && els.gcmpDiffOnly.checked);
    els.gcmpTbody.innerHTML = "";

    const diffIndices = new Set();
    rows.forEach((r, idx) => {
      if (r.type !== "eq") {
        for (let k = Math.max(0, idx - 2); k <= Math.min(rows.length - 1, idx + 2); k += 1) {
          diffIndices.add(k);
        }
      }
    });

    if (rows.length === 0 || (diffOnly && diffIndices.size === 0)) {
      const tr = document.createElement("tr");
      tr.className = "gcmp-row--sep";
      const td = document.createElement("td");
      td.colSpan = 4;
      td.textContent = "Your local file and the Google Doc tab have identical text.";
      tr.appendChild(td);
      els.gcmpTbody.appendChild(tr);
      return;
    }

    let skipped = 0;
    const flushSkipped = () => {
      if (skipped <= 0) return;
      const tr = document.createElement("tr");
      tr.className = "gcmp-row--sep";
      const td = document.createElement("td");
      td.colSpan = 4;
      td.textContent = `⋯ ${skipped} matching line${skipped === 1 ? "" : "s"} hidden (uncheck "Show differences only" to inspect) ⋯`;
      tr.appendChild(td);
      els.gcmpTbody.appendChild(tr);
      skipped = 0;
    };

    rows.forEach((r, idx) => {
      if (diffOnly && !diffIndices.has(idx)) {
        skipped += 1;
        return;
      }
      flushSkipped();
      const tr = document.createElement("tr");
      tr.className = `gcmp-row--${r.type || "eq"}`;

      const tdLNum = document.createElement("td");
      tdLNum.className = "gcmp-cell-ln";
      tdLNum.textContent = r.local_ln ? String(r.local_ln) : "";

      const tdLTxt = document.createElement("td");
      tdLTxt.className = "gcmp-cell-local";
      tdLTxt.textContent = r.local_text || "";

      const tdRNum = document.createElement("td");
      tdRNum.className = "gcmp-cell-ln";
      tdRNum.textContent = r.remote_ln ? String(r.remote_ln) : "";

      const tdRTxt = document.createElement("td");
      tdRTxt.className = "gcmp-cell-remote";
      tdRTxt.textContent = r.remote_text || "";

      tr.appendChild(tdLNum);
      tr.appendChild(tdLTxt);
      tr.appendChild(tdRNum);
      tr.appendChild(tdRTxt);
      els.gcmpTbody.appendChild(tr);
    });
    flushSkipped();
  }

  async function openGdocsCompareModal({ courseCode, markdownFile, docUrl = "", jobId = "", taskId = "" } = {}) {
    if (!courseCode || !markdownFile || !els.gdocsCompareModal) return;
    state.workTracker.gdocsCompare = { courseCode, markdownFile, jobId, taskId, data: null, resolving: false };

    if (els.gcmpPanel) els.gcmpPanel.classList.remove("is-wide");
    if (els.gcmpExpandBtn) els.gcmpExpandBtn.textContent = "Expand wider";
    els.gcmpTitle.textContent = `Compare: ${markdownFile}`;
    els.gcmpSubtitle.textContent = "Loading local file and live Google Doc tab side by side…";
    els.gcmpError.classList.add("hidden");
    els.gcmpError.textContent = "";
    els.gcmpLoading.classList.remove("hidden");
    els.gcmpContent.classList.add("hidden");
    els.gcmpKeepLocalBtn.disabled = true;
    els.gcmpKeepRemoteBtn.disabled = true;
    if (docUrl) {
      els.gcmpDocLink.href = docUrl;
      els.gcmpDocLink.classList.remove("hidden");
    } else {
      els.gcmpDocLink.classList.add("hidden");
    }
    els.gdocsCompareModal.classList.remove("hidden");

    try {
      const resp = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/gdocs/compare`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ markdown_file: markdownFile }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      if (!state.workTracker.gdocsCompare) return;
      state.workTracker.gdocsCompare.data = data;

      els.gcmpTitle.textContent = `Compare: ${data.tab_label || data.filename}`;
      const check = data.check || {};
      const editorTxt = check.last_modified_by ? ` · Last edited in Google Docs by ${check.last_modified_by}` : "";
      els.gcmpSubtitle.textContent = `${data.filename} vs. Google Docs tab "${data.tab_label || data.filename}"${editorTxt}`;
      if (data.doc_url) {
        els.gcmpDocLink.href = data.doc_url;
        els.gcmpDocLink.classList.remove("hidden");
      }

      const st = data.stats || {};
      const totalDiff = Number(st.total_diff_rows || 0);
      if (totalDiff === 0) {
        els.gcmpStats.textContent = "0 line differences found — text matches cleanly.";
      } else {
        els.gcmpStats.textContent = `${totalDiff} differing line${totalDiff === 1 ? "" : "s"} (${st.changed_lines || 0} changed, ${st.local_only || 0} only in local, ${st.remote_only || 0} only in Google Doc)`;
      }

      const conflictsCount = Number(check.conflicts_count || (data.conflicts || []).length || 0);
      if (conflictsCount > 0) {
        els.gcmpNotice.textContent = `Sync detected ${conflictsCount} conflicting section${conflictsCount === 1 ? "" : "s"} edited in both your local file and Google Docs. Compare both columns below, then choose which version to keep.`;
        els.gcmpNotice.classList.remove("hidden");
      } else if (!data.has_remote_text) {
        els.gcmpNotice.textContent = "Could not pull the live Google Doc text for full line comparison — open the Google Doc tab using the link above to compare manually.";
        els.gcmpNotice.classList.remove("hidden");
      } else {
        els.gcmpNotice.classList.add("hidden");
      }

      if (els.gcmpDiffOnly) els.gcmpDiffOnly.checked = totalDiff > 0;
      renderGdocsCompareTable();
      els.gcmpLoading.classList.add("hidden");
      els.gcmpContent.classList.remove("hidden");
      els.gcmpKeepLocalBtn.disabled = false;
      els.gcmpKeepRemoteBtn.disabled = false;
    } catch (err) {
      els.gcmpLoading.classList.add("hidden");
      els.gcmpError.textContent = `Comparison failed: ${err.message || err}`;
      els.gcmpError.classList.remove("hidden");
    }
  }

  async function resolveGdocsCompareConflict(prefer) {
    const ctx = state.workTracker.gdocsCompare;
    if (!ctx || ctx.resolving) return;
    const msg =
      prefer === "local"
        ? `Keep your local file (${ctx.markdownFile}) and overwrite conflicting sections in Google Docs?`
        : `Keep the Google Doc version and overwrite conflicting sections in your local file (${ctx.markdownFile})?`;
    if (!window.confirm(msg)) return;

    ctx.resolving = true;
    els.gcmpKeepLocalBtn.disabled = true;
    els.gcmpKeepRemoteBtn.disabled = true;
    els.gcmpError.classList.add("hidden");
    const activeBtn = prefer === "local" ? els.gcmpKeepLocalBtn : els.gcmpKeepRemoteBtn;
    const prevLabel = activeBtn.textContent;
    activeBtn.textContent = "Syncing…";

    try {
      const resp = await fetch(`/api/courses/${encodeURIComponent(ctx.courseCode)}/gdocs/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          markdown_file: ctx.markdownFile,
          prefer,
          job_id: ctx.jobId,
          task_id: ctx.taskId,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        const errMsg = (data.sync && (data.sync.summary || data.sync.raw_error)) || data.error || `HTTP ${resp.status}`;
        throw new Error(errMsg);
      }
      if (data.tracker) applyWorkTrackerPayload(data.tracker);
      clearGlobalGdocsNotifItem(ctx.courseCode, ctx.markdownFile);
      const resolvedCourseCode = ctx.courseCode;
      closeGdocsCompareModal();
      if (state.githubPublish.open && state.githubPublish.courseCode === resolvedCourseCode) {
        loadGithubPublishState(resolvedCourseCode, {
          baseBranch: state.githubPublish.selectedBase,
          checkRemote: false,
          preserveSelection: true,
        });
      }
      showToast(
        prefer === "local"
          ? (ctx.taskId ? "Kept local edits, synced to Google Docs, and checked off task" : "Kept local edits and synced to Google Docs")
          : (ctx.taskId ? "Kept Google Doc version, updated local file, and checked off task" : "Kept Google Doc version and updated local file")
      );
    } catch (err) {
      els.gcmpError.textContent = `Sync failed: ${err.message || err}`;
      els.gcmpError.classList.remove("hidden");
      ctx.resolving = false;
      els.gcmpKeepLocalBtn.disabled = false;
      els.gcmpKeepRemoteBtn.disabled = false;
      activeBtn.textContent = prevLabel;
    }
  }

  /* ==================== DOCUMENT & GIT PREVIEW MODAL ==================== */
  function closeDocPreviewModal() {
    state.workTracker.docPreview = null;
    if (els.docPreviewModal) els.docPreviewModal.classList.add("hidden");
  }

  function renderDocPreviewBody() {
    const dp = state.workTracker.docPreview;
    if (!dp || !els.docprevBody) return;
    els.docprevBody.innerHTML = "";

    if (dp.kind === "git") {
      els.docprevModeBar.classList.add("hidden");
      const g = dp.gitData || {};
      const files = Array.isArray(g.files) ? g.files : [];
      if (files.length === 0) {
        els.docprevBody.innerHTML = '<p class="empty-text">No uncommitted changes in this folder.</p>';
        return;
      }
      const ul = document.createElement("ul");
      ul.className = "docprev-git-files";
      files.forEach((f) => {
        const li = document.createElement("li");
        li.className = "docprev-git-file";
        li.innerHTML = `<span class="docprev-git-badge">${escapeHtml(f.status || "M")}</span><span>${escapeHtml(f.path || "")}</span>`;
        ul.appendChild(li);
      });
      els.docprevBody.appendChild(ul);

      if (g.diff_text) {
        const pre = document.createElement("pre");
        pre.className = "docprev-raw";
        g.diff_text.split("\n").forEach((line) => {
          const sp = document.createElement("span");
          let cls = "docprev-diff-line";
          if (line.startsWith("+") && !line.startsWith("+++")) cls += " docprev-diff-line--add";
          else if (line.startsWith("-") && !line.startsWith("---")) cls += " docprev-diff-line--del";
          else if (line.startsWith("@@")) cls += " docprev-diff-line--hunk";
          sp.className = cls;
          sp.textContent = line;
          pre.appendChild(sp);
        });
        els.docprevBody.appendChild(pre);
      }
      return;
    }

    els.docprevModeBar.classList.remove("hidden");
    els.docprevModeFormatted.className = dp.mode === "formatted" ? "btn btn-tonal btn-xs" : "btn btn-outlined btn-xs";
    els.docprevModeRaw.className = dp.mode === "raw" ? "btn btn-tonal btn-xs" : "btn btn-outlined btn-xs";

    if (dp.mode === "raw") {
      const pre = document.createElement("pre");
      pre.className = "docprev-raw";
      pre.textContent = dp.content || "";
      els.docprevBody.appendChild(pre);
    } else {
      const div = document.createElement("div");
      div.className = "markdown-rendered";
      div.innerHTML = renderMarkdownToHtml(dp.content || "");
      els.docprevBody.appendChild(div);
    }
  }

  async function openDocPreviewModal({ filePath, label = "Document preview", copyable = false } = {}) {
    if (!filePath || !els.docPreviewModal) return;
    els.docprevTitle.textContent = label;
    els.docprevSubtitle.textContent = "Loading…";
    els.docprevBody.innerHTML = '<p class="empty-text">Loading document…</p>';
    els.docprevModeBar.classList.add("hidden");
    els.docPreviewModal.classList.remove("hidden");

    try {
      const resp = await fetch(`/api/work-tracker/doc-preview?path=${encodeURIComponent(filePath)}`, { cache: "no-store" });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      state.workTracker.docPreview = {
        kind: "doc",
        title: data.title || label,
        subtitle: data.filename || filePath,
        content: data.content || "",
        mode: "formatted",
        copyable,
      };
      els.docprevTitle.textContent = state.workTracker.docPreview.title;
      els.docprevSubtitle.textContent = state.workTracker.docPreview.subtitle;
      renderDocPreviewBody();
    } catch (err) {
      els.docprevSubtitle.textContent = "";
      els.docprevBody.innerHTML = `<p class="modal-inline-error">Could not load document: ${escapeHtml(err.message || String(err))}</p>`;
    }
  }

  async function openGitDiffPreviewModal({ scope = "", label = "Uncommitted Git changes" } = {}) {
    if (!els.docPreviewModal) return;
    els.docprevTitle.textContent = label;
    els.docprevSubtitle.textContent = "Checking local Git changes…";
    els.docprevBody.innerHTML = '<p class="empty-text">Loading uncommitted changes…</p>';
    els.docprevModeBar.classList.add("hidden");
    els.docPreviewModal.classList.remove("hidden");

    try {
      const qs = scope ? `?scope=${encodeURIComponent(scope)}` : "";
      const resp = await fetch(`/api/work-tracker/git-status${qs}`, { cache: "no-store" });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || `HTTP ${resp.status}`);
      state.workTracker.docPreview = {
        kind: "git",
        title: label,
        subtitle: `Branch: ${data.branch} · Scope: ${data.scope} (${(data.files || []).length} changed file${(data.files || []).length === 1 ? "" : "s"})`,
        content: data.diff_text || "",
        gitData: data,
      };
      els.docprevTitle.textContent = label;
      els.docprevSubtitle.textContent = state.workTracker.docPreview.subtitle;
      renderDocPreviewBody();
    } catch (err) {
      els.docprevSubtitle.textContent = "";
      els.docprevBody.innerHTML = `<p class="modal-inline-error">Could not inspect Git changes: ${escapeHtml(err.message || String(err))}</p>`;
    }
  }

  /* ==================== PUSH TO GITHUB & PR READINESS SIDE PANEL ==================== */

  function closeGithubPublishPanel() {
    state.githubPublish.open = false;
    if (els.githubPublishModal) {
      els.githubPublishModal.classList.add("hidden");
    }
  }

  function buildGithubComparePrUrl(data, baseBranch, prTitle) {
    if (!data || !data.git) return "";
    const httpsUrl = data.git.github_https_url || "";
    const headBranch = data.git.branch || "";
    if (!httpsUrl || !baseBranch || !headBranch || baseBranch === headBranch) return "";
    const encBase = baseBranch.split("/").map(encodeURIComponent).join("/");
    const encHead = headBranch.split("/").map(encodeURIComponent).join("/");
    const params = new URLSearchParams();
    params.set("expand", "1");
    const cleanTitle = (prTitle || (data.defaults && data.defaults.pr_title) || "").trim();
    const cleanBody = (data.defaults && data.defaults.pr_body) || "";
    if (cleanTitle) params.set("title", cleanTitle);
    if (cleanBody) params.set("body", cleanBody);
    return `${httpsUrl.replace(/\/+$/, "")}/compare/${encBase}...${encHead}?${params.toString()}`;
  }

  function applyGithubPublishPayload(data, { preserveSelection = false } = {}) {
    const gp = state.githubPublish;
    const prevSelected = preserveSelection ? new Set(gp.selectedFiles) : null;
    gp.data = data;

    const allKnown = [
      ...(data.files && data.files.course ? data.files.course : []),
      ...(data.files && data.files.related ? data.files.related : []),
      ...(data.files && data.files.other ? data.files.other : []),
    ];
    const validSet = new Set(allKnown.map((f) => f.path));

    const nextSelected = new Set();
    if (prevSelected && preserveSelection) {
      prevSelected.forEach((p) => {
        if (validSet.has(p)) nextSelected.add(p);
      });
    } else {
      allKnown.forEach((f) => {
        if (f.default_selected) nextSelected.add(f.path);
      });
    }
    gp.selectedFiles = nextSelected;

    gp.selectedBase = (data.git && data.git.base_branch) || "";
    if (!gp.commitMessageDirty) {
      gp.commitMessage = (data.defaults && data.defaults.commit_message) || "";
    }
    if (!gp.prTitleDirty) {
      gp.prTitle = (data.defaults && data.defaults.pr_title) || "";
    }
  }

  function renderGithubFileGroup(containerEl, files, { isCourseGroup = false } = {}) {
    containerEl.innerHTML = "";
    const gp = state.githubPublish;
    files.forEach((file) => {
      const label = document.createElement("label");
      label.className = "ghp-file-row";

      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = gp.selectedFiles.has(file.path);
      cb.disabled = gp.pushing;
      cb.addEventListener("change", () => {
        if (cb.checked) {
          gp.selectedFiles.add(file.path);
        } else {
          gp.selectedFiles.delete(file.path);
        }
        renderGithubPublishPanel();
      });

      const pathSpan = document.createElement("span");
      pathSpan.className = "ghp-file-path";
      pathSpan.textContent = isCourseGroup ? file.display_name : file.path;
      pathSpan.title = file.path;

      const statusSpan = document.createElement("span");
      statusSpan.className = `ghp-file-status ghp-file-status--${file.status || "modified"}`;
      statusSpan.textContent = file.status_label || "Modified";

      label.appendChild(cb);
      label.appendChild(pathSpan);
      label.appendChild(statusSpan);
      containerEl.appendChild(label);
    });
  }

  function renderGithubPublishPanel() {
    const gp = state.githubPublish;
    const data = gp.data;
    if (!els.githubPublishModal) return;

    els.ghpLoading.classList.toggle("hidden", !gp.loading || Boolean(data));
    els.ghpContent.classList.toggle("hidden", !data);
    if (!data) return;

    const git = data.git || {};
    const files = data.files || { course: [], related: [], other: [] };
    const issues = data.issues || {};

    els.ghpTitle.textContent = "Push to GitHub";
    els.ghpSubtitle.textContent = `${data.course_title || data.course_code} · ${data.course_code}`;

    // Repo link in footer
    if (git.github_https_url) {
      els.ghpRepoLink.href = git.github_https_url;
      els.ghpRepoLink.classList.remove("hidden");
    } else {
      els.ghpRepoLink.classList.add("hidden");
    }

    // Branch strip
    els.ghpBranchName.textContent = git.branch || "unknown";
    let syncText = "";
    if (git.is_protected_branch) {
      syncText = "Protected branch — switch to a feature branch first";
    } else if (!git.remote_branch_exists) {
      syncText = git.ahead_of_base > 0
        ? `Not pushed to GitHub yet (${git.ahead_of_base} local commit${git.ahead_of_base === 1 ? "" : "s"})`
        : "Not pushed to GitHub yet";
    } else if (git.unpushed_commits > 0) {
      syncText = `${git.unpushed_commits} local commit${git.unpushed_commits === 1 ? "" : "s"} waiting to push`;
    } else {
      syncText = `Up to date on GitHub (${git.head_short || "HEAD"})`;
    }
    els.ghpBranchSyncStatus.textContent = syncText;

    // Base branch selector
    const options = Array.isArray(git.base_branch_options) && git.base_branch_options.length
      ? git.base_branch_options
      : [git.base_branch || "main"];
    els.ghpBaseSelect.innerHTML = "";
    options.forEach((br) => {
      const opt = document.createElement("option");
      opt.value = br;
      opt.textContent = br === git.default_base_branch ? `${br} (default)` : br;
      els.ghpBaseSelect.appendChild(opt);
    });
    if (gp.selectedBase && options.includes(gp.selectedBase)) {
      els.ghpBaseSelect.value = gp.selectedBase;
    } else {
      gp.selectedBase = options[0];
      els.ghpBaseSelect.value = gp.selectedBase;
    }
    els.ghpBaseSelect.disabled = gp.pushing || gp.loading;

    // Protected branch banner
    const sameAsBase = Boolean(git.branch && gp.selectedBase && git.branch === gp.selectedBase);
    const blockedBranch = Boolean(git.is_protected_branch || sameAsBase);
    if (blockedBranch) {
      els.ghpProtectedBanner.textContent =
        `Direct pushes to ${git.branch} are blocked to protect the base branch. Switch to a feature branch in Git, then click Refresh.`;
      els.ghpProtectedBanner.classList.remove("hidden");
    } else {
      els.ghpProtectedBanner.classList.add("hidden");
    }

    // Staged-outside-course warning
    const stagedOutside = Array.isArray(git.staged_outside_course) ? git.staged_outside_course : [];
    const unselectedStaged = stagedOutside.filter((p) => !gp.selectedFiles.has(p));
    if (unselectedStaged.length > 0 && gp.selectedFiles.size > 0) {
      els.ghpStagedWarning.textContent =
        `${unselectedStaged.length} other file${unselectedStaged.length === 1 ? " is" : "s are"} already staged in Git (${unselectedStaged.slice(0, 2).join(", ")}). Include or unstage them before committing so unrelated edits aren't committed.`;
      els.ghpStagedWarning.classList.remove("hidden");
    } else {
      els.ghpStagedWarning.classList.add("hidden");
    }

    // Step 1 file groups
    const courseFiles = files.course || [];
    const relatedFiles = files.related || [];
    const otherFiles = files.other || [];
    const selectedCourseCount = courseFiles.filter((f) => gp.selectedFiles.has(f.path)).length;
    const selectedRelatedCount = relatedFiles.filter((f) => gp.selectedFiles.has(f.path)).length;
    const selectedOtherCount = otherFiles.filter((f) => gp.selectedFiles.has(f.path)).length;
    const totalSelected = gp.selectedFiles.size;

    els.ghpCourseFilesLabel.textContent = courseFiles.length
      ? `This course's files (${selectedCourseCount} of ${courseFiles.length} selected)`
      : "This course's files (0 uncommitted)";
    els.ghpCourseSelectControls.classList.toggle("hidden", courseFiles.length === 0);
    els.ghpCourseFilesEmpty.classList.toggle("hidden", courseFiles.length > 0);
    els.ghpCourseFilesList.classList.toggle("hidden", courseFiles.length === 0);
    renderGithubFileGroup(els.ghpCourseFilesList, courseFiles, { isCourseGroup: true });

    if (relatedFiles.length > 0) {
      els.ghpRelatedGroup.classList.remove("hidden");
      els.ghpRelatedFilesLabel.textContent =
        `Related changes in repository (${selectedRelatedCount} of ${relatedFiles.length} selected)`;
      renderGithubFileGroup(els.ghpRelatedFilesList, relatedFiles, { isCourseGroup: false });
    } else {
      els.ghpRelatedGroup.classList.add("hidden");
    }

    if (otherFiles.length > 0) {
      els.ghpOtherDetails.classList.remove("hidden");
      els.ghpOtherSummary.textContent = selectedOtherCount > 0
        ? `Other local files (${selectedOtherCount} of ${otherFiles.length} selected)`
        : `Other local files (${otherFiles.length} excluded by default)`;
      renderGithubFileGroup(els.ghpOtherFilesList, otherFiles, { isCourseGroup: false });
    } else {
      els.ghpOtherDetails.classList.add("hidden");
    }

    // Commit message input
    els.ghpCommitMsgWrap.classList.toggle("hidden", totalSelected === 0);
    if (document.activeElement !== els.ghpCommitMsg) {
      els.ghpCommitMsg.value = gp.commitMessage;
    }
    els.ghpCommitMsg.disabled = gp.pushing || blockedBranch;

    // Push button state & label
    const needsPushOnly = totalSelected === 0 && (!git.remote_branch_exists || git.unpushed_commits > 0);
    const canSubmitPush = !blockedBranch && !gp.pushing && (totalSelected > 0 || needsPushOnly);
    els.ghpPushBtn.disabled = !canSubmitPush;
    if (gp.pushing) {
      els.ghpPushBtn.textContent = totalSelected > 0 ? "Committing and pushing…" : "Pushing branch…";
    } else if (totalSelected > 0) {
      els.ghpPushBtn.textContent = `Commit and push ${totalSelected} file${totalSelected === 1 ? "" : "s"}`;
    } else if (needsPushOnly) {
      els.ghpPushBtn.textContent = "Push branch to GitHub";
    } else {
      els.ghpPushBtn.textContent = "Branch is up to date";
    }

    if (blockedBranch) {
      els.ghpPushHint.textContent = "Switch to a feature branch to push.";
    } else if (totalSelected > 0) {
      els.ghpPushHint.textContent = `Pushes to origin/${git.branch} without modifying ${gp.selectedBase}.`;
    } else if (needsPushOnly) {
      els.ghpPushHint.textContent = `Pushes existing local commits to origin/${git.branch}.`;
    } else {
      els.ghpPushHint.textContent = "No uncommitted files selected or unpushed commits.";
    }

    // Push feedback banner
    if (gp.feedback && gp.feedback.text) {
      els.ghpPushFeedback.className = `ghp-alert ghp-alert--${gp.feedback.kind || "ok"}`;
      els.ghpPushFeedback.textContent = gp.feedback.text;
      els.ghpPushFeedback.classList.remove("hidden");
    } else {
      els.ghpPushFeedback.classList.add("hidden");
    }

    // Step 2: Pull Request readiness gate
    const rq = issues.review_queue || { count: 0, items: [] };
    const bp = issues.blueprint || { count: 0, items: [], checks_passed_count: 0, has_scan: false };
    const gd = issues.gdocs_conflicts || { count: 0, items: [], has_linked_gdocs: false, linked_tab_count: 0 };
    const openIssuesCount = Number(issues.open_issue_count || 0);

    els.ghpCheckGdocsBtn.classList.toggle("hidden", !gd.has_linked_gdocs);
    els.ghpCheckGdocsBtn.disabled = gp.checkingGdocs || gp.loading;
    els.ghpCheckGdocsBtn.textContent = gp.checkingGdocs ? "Checking Google Docs…" : "Check Google Docs";

    if (openIssuesCount > 0) {
      els.ghpGateSummary.textContent =
        `Pull Request is locked until all ${openIssuesCount} open issue${openIssuesCount === 1 ? "" : "s"} below ${openIssuesCount === 1 ? "is" : "are"} closed.`;
    } else if (!data.branch_pushed_and_clean) {
      els.ghpGateSummary.textContent =
        "All course issues are closed. Commit and push your branch in Step 1 to unlock Pull Request.";
    } else {
      els.ghpGateSummary.textContent =
        `All checks passed and origin/${git.branch} is up to date. Ready to create a Pull Request.`;
    }

    // Render 3 blocking check rows
    els.ghpChecksList.innerHTML = "";

    const buildCheckRow = ({ title, meta, passed, actionLabel, onAction, subItems = [] }) => {
      const row = document.createElement("div");
      row.className = "ghp-check-row";

      const main = document.createElement("div");
      main.className = "ghp-check-main";

      const left = document.createElement("div");
      left.className = "ghp-check-left";

      const dot = document.createElement("span");
      dot.className = `ghp-status-dot ${passed ? "ghp-status-dot--pass" : "ghp-status-dot--block"}`;
      dot.setAttribute("aria-hidden", "true");

      const textWrap = document.createElement("div");
      const titleEl = document.createElement("div");
      titleEl.className = "ghp-check-title";
      titleEl.textContent = title;
      const metaEl = document.createElement("div");
      metaEl.className = "ghp-check-meta";
      metaEl.textContent = meta;
      textWrap.appendChild(titleEl);
      textWrap.appendChild(metaEl);

      left.appendChild(dot);
      left.appendChild(textWrap);
      main.appendChild(left);

      if (actionLabel && typeof onAction === "function") {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn btn-outlined btn-xs";
        btn.textContent = actionLabel;
        btn.addEventListener("click", onAction);
        main.appendChild(btn);
      }

      row.appendChild(main);

      if (subItems.length > 0) {
        const ul = document.createElement("ul");
        ul.className = "ghp-check-items";
        subItems.slice(0, 5).forEach((sub) => {
          const li = document.createElement("li");
          li.className = "ghp-check-item";
          const txt = document.createElement("span");
          txt.className = "ghp-check-item-text";
          txt.textContent = sub.text;
          li.appendChild(txt);
          if (sub.actionLabel && typeof sub.onAction === "function") {
            const subBtn = document.createElement("button");
            subBtn.type = "button";
            subBtn.className = "btn btn-text btn-xs";
            subBtn.textContent = sub.actionLabel;
            subBtn.addEventListener("click", sub.onAction);
            li.appendChild(subBtn);
          }
          ul.appendChild(li);
        });
        if (subItems.length > 5) {
          const more = document.createElement("li");
          more.className = "ghp-check-item";
          more.textContent = `+ ${subItems.length - 5} more item${subItems.length - 5 === 1 ? "" : "s"}`;
          ul.appendChild(more);
        }
        row.appendChild(ul);
      }
      return row;
    };

    // 1. Review Queue check
    els.ghpChecksList.appendChild(
      buildCheckRow({
        title: "Review Queue",
        meta: rq.count === 0
          ? "0 open items"
          : `${rq.count} open item${rq.count === 1 ? "" : "s"} blocking Pull Request`,
        passed: rq.count === 0,
        actionLabel: rq.count > 0 ? "Open Review queue" : "",
        onAction: rq.count > 0
          ? () => {
              const targetPage = (rq.items[0] && rq.items[0].page_filename) || null;
              closeGithubPublishPanel();
              if (state.currentCourseCode !== gp.courseCode) {
                openCourse(gp.courseCode, targetPage);
              }
              setReviewDrawerOpen(true);
            }
          : null,
        subItems: (rq.items || []).map((it) => ({
          text: `${it.page_label}: ${it.target_summary || it.note}`,
        })),
      })
    );

    // 2. Blueprint gap review check
    const bpMeta = bp.count > 0
      ? `${bp.count} pending Blueprint item${bp.count === 1 ? "" : "s"} blocking Pull Request`
      : bp.has_scan
        ? `0 pending (${bp.checks_passed_count} automated check${bp.checks_passed_count === 1 ? "" : "s"} passed)`
        : "0 pending items";
    els.ghpChecksList.appendChild(
      buildCheckRow({
        title: "Blueprint gap review",
        meta: bpMeta,
        passed: bp.count === 0,
        actionLabel: bp.count > 0 ? "Open Blueprint review" : "",
        onAction: bp.count > 0
          ? () => {
              closeGithubPublishPanel();
              openBlueprintPage(gp.courseCode, { statusFilter: "pending" });
            }
          : null,
        subItems: (bp.items || []).map((it) => ({
          text: `${it.page_label}: ${it.title}`,
        })),
      })
    );

    // 3. Google Doc sync conflicts check
    let gdMeta = "0 unresolved conflicts";
    if (gd.count > 0) {
      gdMeta = `${gd.count} unresolved Google Doc sync conflict${gd.count === 1 ? "" : "s"} blocking Pull Request`;
    } else if (gd.has_linked_gdocs && gd.last_live_checked_at) {
      gdMeta = `0 conflicts (live checked ${formatShortDateTime(gd.last_live_checked_at)})`;
    } else if (gd.has_linked_gdocs) {
      gdMeta = `0 local conflict markers across ${gd.linked_tab_count} linked tab${gd.linked_tab_count === 1 ? "" : "s"}`;
    } else {
      gdMeta = "No linked Google Doc tabs for this item";
    }
    els.ghpChecksList.appendChild(
      buildCheckRow({
        title: "Google Doc sync conflicts",
        meta: gdMeta,
        passed: gd.count === 0,
        subItems: (gd.items || []).map((it) => ({
          text: `${it.tab_label} (${it.markdown_file})`,
          actionLabel: "Compare side by side",
          onAction: () => {
            openGdocsCompareModal({
              courseCode: gp.courseCode,
              markdownFile: it.markdown_file,
              docUrl: it.doc_url || "",
            });
          },
        })),
      })
    );

    // Non-blocking Job Tracker reminders
    const reminders = Array.isArray(issues.reminders) ? issues.reminders : [];
    els.ghpRemindersWrap.classList.toggle("hidden", reminders.length === 0);
    els.ghpRemindersList.innerHTML = "";
    reminders.forEach((rem) => {
      const row = document.createElement("div");
      row.className = "ghp-reminder-row";
      const txt = document.createElement("span");
      txt.textContent = `${rem.text} (${WT_TASK_STATE_LABELS[rem.state] || rem.state})`;
      row.appendChild(txt);
      if (rem.job_id && rem.task_id) {
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "btn btn-text btn-xs";
        openBtn.textContent = "Open task";
        openBtn.addEventListener("click", () => {
          closeGithubPublishPanel();
          openTaskDrawer(rem.job_id, rem.task_id);
        });
        row.appendChild(openBtn);
      }
      els.ghpRemindersList.appendChild(row);
    });

    // PR Title & Create Pull Request button
    if (document.activeElement !== els.ghpPrTitle) {
      els.ghpPrTitle.value = gp.prTitle;
    }
    const prAllowed = Boolean(data.pr_allowed && !sameAsBase && git.github_https_url);
    els.ghpCreatePrBtn.disabled = !prAllowed;
    els.ghpPrTargetNote.textContent = git.branch && gp.selectedBase
      ? `${git.branch} → ${gp.selectedBase}`
      : "";

    const lockReasons = Array.isArray(data.pr_lock_reasons) ? [...data.pr_lock_reasons] : [];
    if (sameAsBase && !lockReasons.some((r) => r.includes(git.branch))) {
      lockReasons.unshift(`Target base branch cannot match current branch (${git.branch}).`);
    }
    if (!prAllowed && lockReasons.length > 0) {
      els.ghpPrLockMsg.textContent = `Pull Request locked: ${lockReasons.join(" ")}`;
      els.ghpPrLockMsg.classList.remove("hidden");
    } else {
      els.ghpPrLockMsg.classList.add("hidden");
    }
  }

  async function loadGithubPublishState(courseCode, { baseBranch = "", checkRemote = false, preserveSelection = false } = {}) {
    const gp = state.githubPublish;
    gp.loading = true;
    renderGithubPublishPanel();
    try {
      const qs = new URLSearchParams();
      if (baseBranch) qs.set("base", baseBranch);
      if (checkRemote) qs.set("check_remote", "1");
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      const resp = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/github-publish${suffix}`, {
        cache: "no-store",
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${resp.status}`);
      }
      applyGithubPublishPayload(data, { preserveSelection });
    } catch (err) {
      gp.feedback = { kind: "error", text: `Could not load GitHub publish status: ${err.message}` };
      showToast(`Could not load GitHub status: ${err.message}`);
    } finally {
      gp.loading = false;
      renderGithubPublishPanel();
    }
  }

  async function openGithubPublishPanel(courseCode) {
    if (!courseCode || !els.githubPublishModal) return;
    const gp = state.githubPublish;
    const isSameCourse = gp.courseCode === courseCode;
    gp.open = true;
    gp.courseCode = courseCode;
    gp.data = null;
    gp.feedback = null;
    gp.commitMessageDirty = false;
    gp.prTitleDirty = false;
    if (!isSameCourse) {
      gp.selectedFiles = new Set();
      gp.selectedBase = "";
    }
    const course = getCourse(courseCode);
    els.ghpSubtitle.textContent = course ? `${course.title} · ${course.code}` : courseCode;
    els.githubPublishModal.classList.remove("hidden");
    await loadGithubPublishState(courseCode, { checkRemote: false, preserveSelection: false });
  }

  async function submitGithubPush() {
    const gp = state.githubPublish;
    const data = gp.data;
    if (!data || gp.pushing) return;

    const selectedList = Array.from(gp.selectedFiles);
    const commitMsg = (els.ghpCommitMsg.value || "").trim();
    if (selectedList.length > 0 && !commitMsg) {
      gp.feedback = { kind: "error", text: "Enter a commit message before committing and pushing." };
      renderGithubPublishPanel();
      els.ghpCommitMsg.focus();
      return;
    }

    gp.pushing = true;
    gp.feedback = null;
    renderGithubPublishPanel();

    try {
      const resp = await fetch(`/api/courses/${encodeURIComponent(gp.courseCode)}/github-publish/push`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          files: selectedList,
          commit_message: commitMsg,
          expected_branch: data.git ? data.git.branch : "",
          base_branch: gp.selectedBase,
        }),
      });
      const res = await resp.json();
      if (res.publish && res.publish.ok) {
        applyGithubPublishPayload(res.publish, { preserveSelection: false });
      }
      if (!resp.ok || !res.ok) {
        throw new Error(res.error || `HTTP ${resp.status}`);
      }
      const p = res.push || {};
      const msg = p.committed
        ? `Committed ${(p.committed_files || []).length} file${(p.committed_files || []).length === 1 ? "" : "s"} (${p.commit_short}) and pushed to origin/${p.branch}.`
        : `Pushed branch origin/${p.branch} (${p.commit_short}).`;
      gp.feedback = { kind: "ok", text: msg };
      gp.commitMessageDirty = false;
      showToast(msg);
      await fetchCourses({ silent: true });
      if (state.currentCourseCode) renderViewerChrome();
    } catch (err) {
      gp.feedback = { kind: "error", text: err.message || "Could not push to GitHub." };
      showToast("GitHub push failed — see panel for details");
    } finally {
      gp.pushing = false;
      renderGithubPublishPanel();
    }
  }

  async function checkGdocsFromGithubPanel() {
    const gp = state.githubPublish;
    if (!gp.courseCode || gp.checkingGdocs) return;
    gp.checkingGdocs = true;
    renderGithubPublishPanel();
    try {
      const resp = await fetch(
        `/api/courses/${encodeURIComponent(gp.courseCode)}/github-publish/check-gdocs`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ base_branch: gp.selectedBase }),
        }
      );
      const res = await resp.json();
      if (!resp.ok || !res.ok) {
        throw new Error(res.error || `HTTP ${resp.status}`);
      }
      if (res.publish && res.publish.ok) {
        applyGithubPublishPayload(res.publish, { preserveSelection: true });
      }
      const summary = res.conflicts_found > 0
        ? `Checked ${res.checked_tabs} Google Doc tabs: found ${res.conflicts_found} sync conflict${res.conflicts_found === 1 ? "" : "s"}.`
        : `Checked ${res.checked_tabs} Google Doc tabs: 0 sync conflicts.`;
      showToast(summary);
    } catch (err) {
      showToast(`Google Docs check failed: ${err.message}`);
    } finally {
      gp.checkingGdocs = false;
      renderGithubPublishPanel();
    }
  }

  if (els.githubPublishBtn) {
    els.githubPublishBtn.addEventListener("click", () => {
      if (state.currentCourseCode) {
        openGithubPublishPanel(state.currentCourseCode);
      }
    });
  }
  if (els.ghpCloseBtn) els.ghpCloseBtn.addEventListener("click", closeGithubPublishPanel);
  if (els.ghpDoneBtn) els.ghpDoneBtn.addEventListener("click", closeGithubPublishPanel);
  if (els.githubPublishModal) {
    els.githubPublishModal.addEventListener("click", (e) => {
      if (e.target === els.githubPublishModal) closeGithubPublishPanel();
    });
  }
  if (els.ghpRefreshBtn) {
    els.ghpRefreshBtn.addEventListener("click", () => {
      if (state.githubPublish.courseCode) {
        loadGithubPublishState(state.githubPublish.courseCode, {
          baseBranch: state.githubPublish.selectedBase,
          checkRemote: true,
          preserveSelection: true,
        });
      }
    });
  }
  if (els.ghpBaseSelect) {
    els.ghpBaseSelect.addEventListener("change", () => {
      state.githubPublish.selectedBase = els.ghpBaseSelect.value;
      if (state.githubPublish.courseCode) {
        loadGithubPublishState(state.githubPublish.courseCode, {
          baseBranch: state.githubPublish.selectedBase,
          checkRemote: false,
          preserveSelection: true,
        });
      }
    });
  }
  if (els.ghpCommitMsg) {
    els.ghpCommitMsg.addEventListener("input", () => {
      state.githubPublish.commitMessage = els.ghpCommitMsg.value;
      state.githubPublish.commitMessageDirty = true;
    });
  }
  if (els.ghpPrTitle) {
    els.ghpPrTitle.addEventListener("input", () => {
      state.githubPublish.prTitle = els.ghpPrTitle.value;
      state.githubPublish.prTitleDirty = true;
    });
  }
  if (els.ghpSelectCourseAll) {
    els.ghpSelectCourseAll.addEventListener("click", () => {
      const list = (state.githubPublish.data && state.githubPublish.data.files && state.githubPublish.data.files.course) || [];
      list.forEach((f) => state.githubPublish.selectedFiles.add(f.path));
      renderGithubPublishPanel();
    });
  }
  if (els.ghpSelectCourseNone) {
    els.ghpSelectCourseNone.addEventListener("click", () => {
      const list = (state.githubPublish.data && state.githubPublish.data.files && state.githubPublish.data.files.course) || [];
      list.forEach((f) => state.githubPublish.selectedFiles.delete(f.path));
      renderGithubPublishPanel();
    });
  }
  if (els.ghpSelectRelatedAll) {
    els.ghpSelectRelatedAll.addEventListener("click", () => {
      const list = (state.githubPublish.data && state.githubPublish.data.files && state.githubPublish.data.files.related) || [];
      list.forEach((f) => state.githubPublish.selectedFiles.add(f.path));
      renderGithubPublishPanel();
    });
  }
  if (els.ghpSelectRelatedNone) {
    els.ghpSelectRelatedNone.addEventListener("click", () => {
      const list = (state.githubPublish.data && state.githubPublish.data.files && state.githubPublish.data.files.related) || [];
      list.forEach((f) => state.githubPublish.selectedFiles.delete(f.path));
      renderGithubPublishPanel();
    });
  }
  if (els.ghpPreviewDiffBtn) {
    els.ghpPreviewDiffBtn.addEventListener("click", () => {
      const d = state.githubPublish.data;
      if (!d) return;
      const scope = (d.course_prefix || "").replace(/\/+$/, "");
      openGitDiffPreviewModal({
        scope,
        label: `Git diff — ${d.course_title || d.course_code}`,
      });
    });
  }
  if (els.ghpPushBtn) {
    els.ghpPushBtn.addEventListener("click", submitGithubPush);
  }
  if (els.ghpCheckGdocsBtn) {
    els.ghpCheckGdocsBtn.addEventListener("click", checkGdocsFromGithubPanel);
  }
  if (els.ghpCreatePrBtn) {
    els.ghpCreatePrBtn.addEventListener("click", () => {
      const gp = state.githubPublish;
      const d = gp.data;
      if (!d || !d.pr_allowed || els.ghpCreatePrBtn.disabled) return;
      const url = buildGithubComparePrUrl(d, gp.selectedBase, els.ghpPrTitle.value);
      if (!url) {
        showToast("Could not build GitHub Pull Request URL for this remote.");
        return;
      }
      window.open(url, "_blank", "noopener");
      showToast("Opened GitHub New Pull Request page in a new tab");
    });
  }

  // =========================================================================
  // GOOGLE DRIVE COURSE FOLDER MODAL
  // =========================================================================
  function closeDriveFolderModal() {
    state.driveFolder.open = false;
    if (els.driveFolderModal) {
      els.driveFolderModal.classList.add("hidden");
    }
  }

  function renderDriveFolderModal() {
    const dfState = state.driveFolder;
    const data = dfState.data;
    const course = getCourse(dfState.courseCode);
    const title = (data && data.course_title) || (course && course.title) || dfState.courseCode;
    const code = dfState.courseCode;

    if (els.dfModalSubtitle) {
      els.dfModalSubtitle.textContent = `${title} (${code})`;
    }

    const driveInfo = (data && data.drive_folder) || (course && course.drive_folder) || {};
    const linked = Boolean(driveInfo && driveInfo.linked && driveInfo.folder_url);
    const busy = Boolean(dfState.loading || dfState.saving || dfState.creatingLocal || dfState.scanning);

    if (els.dfOpenLink) {
      if (linked) {
        els.dfOpenLink.href = driveInfo.folder_url;
        els.dfOpenLink.classList.remove("hidden");
      } else {
        els.dfOpenLink.classList.add("hidden");
      }
    }
    if (els.dfRemoveBtn) {
      els.dfRemoveBtn.classList.toggle("hidden", !linked);
      els.dfRemoveBtn.disabled = busy;
    }
    if (els.dfSaveBtn) {
      els.dfSaveBtn.disabled = busy;
      els.dfSaveBtn.textContent = dfState.saving ? "Saving…" : "Save folder URL";
    }
    if (els.dfUrlInput) {
      els.dfUrlInput.disabled = busy;
    }

    if (els.dfStatusMsg) {
      if (dfState.status && dfState.status.text) {
        els.dfStatusMsg.textContent = dfState.status.text;
        els.dfStatusMsg.classList.toggle("is-error", dfState.status.kind === "error");
        els.dfStatusMsg.classList.remove("hidden");
      } else {
        els.dfStatusMsg.classList.add("hidden");
      }
    }

    const localInfo = (data && data.local_folder) || null;
    if (els.dfLocalInfo) {
      if (localInfo && localInfo.exists && localInfo.path) {
        els.dfLocalInfo.innerHTML = "";
        const prefix = document.createTextNode(
          localInfo.has_gemini_md
            ? "Synced with GEMINI.md in "
            : "Local folder ready (saving will create GEMINI.md in "
        );
        const codeEl = document.createElement("code");
        codeEl.textContent = localInfo.path;
        els.dfLocalInfo.appendChild(prefix);
        els.dfLocalInfo.appendChild(codeEl);
        if (!localInfo.has_gemini_md) {
          els.dfLocalInfo.appendChild(document.createTextNode(")"));
        }
        els.dfLocalInfo.classList.remove("hidden");
      } else {
        els.dfLocalInfo.classList.add("hidden");
      }
    }

    if (els.dfCreateLocalSection) {
      const showCreate = Boolean(data && localInfo && !localInfo.exists);
      els.dfCreateLocalSection.classList.toggle("hidden", !showCreate);
      if (showCreate && els.dfTrackSelect) {
        const tracks = Array.isArray(data.available_tracks) ? data.available_tracks : ["agent-security", "standalone"];
        const prev = els.dfTrackSelect.value;
        els.dfTrackSelect.innerHTML = "";
        tracks.forEach((tr) => {
          const opt = document.createElement("option");
          opt.value = tr;
          opt.textContent = tr === "standalone" ? "standalone (no learning path)" : tr;
          els.dfTrackSelect.appendChild(opt);
        });
        const customOpt = document.createElement("option");
        customOpt.value = "__custom__";
        customOpt.textContent = "Custom learning path…";
        els.dfTrackSelect.appendChild(customOpt);
        if (prev && Array.from(els.dfTrackSelect.options).some((o) => o.value === prev)) {
          els.dfTrackSelect.value = prev;
        } else if (data.suggested_track && tracks.includes(data.suggested_track)) {
          els.dfTrackSelect.value = data.suggested_track;
        }
        if (els.dfCustomTrackInput) {
          els.dfCustomTrackInput.classList.toggle("hidden", els.dfTrackSelect.value !== "__custom__");
        }
      }
      if (els.dfCreateLocalBtn) {
        els.dfCreateLocalBtn.disabled = busy;
        els.dfCreateLocalBtn.textContent = dfState.creatingLocal ? "Creating…" : "Create folder & GEMINI.md";
      }
    }

    if (els.dfScanBtn) {
      const hasUrl = Boolean((els.dfUrlInput && els.dfUrlInput.value.trim()) || linked);
      const cliOk = !data || data.gdrive_available !== false;
      els.dfScanBtn.disabled = busy || !hasUrl || !cliOk;
      els.dfScanBtn.textContent = dfState.scanning ? "Scanning…" : "Scan folder";
    }
    if (els.dfScanHint && data && data.gdrive_available === false) {
      els.dfScanHint.textContent = "Google Drive CLI is not available on this machine.";
    } else if (els.dfScanHint && dfState.scan && dfState.scan.ok) {
      const fname = dfState.scan.folder_name ? ` in “${dfState.scan.folder_name}”` : "";
      els.dfScanHint.textContent = `${dfState.scan.count} item${dfState.scan.count === 1 ? "" : "s"} found${fname}.`;
    } else if (els.dfScanHint) {
      els.dfScanHint.textContent = "List Google Docs, Sheets, Slides, and subfolders inside this folder.";
    }

    if (els.dfScanList) {
      els.dfScanList.innerHTML = "";
      if (dfState.scan && dfState.scan.ok) {
        els.dfScanList.classList.remove("hidden");
        const items = Array.isArray(dfState.scan.items) ? dfState.scan.items : [];
        if (items.length === 0) {
          const empty = document.createElement("p");
          empty.className = "df-scan-empty";
          empty.textContent = "No files found in this Drive folder yet.";
          els.dfScanList.appendChild(empty);
        } else {
          const linkedDocId = (data && data.linked_gdoc && data.linked_gdoc.doc_id) || "";
          const canLinkDoc = Boolean(localInfo && localInfo.exists);
          items.forEach((item) => {
            const row = document.createElement("div");
            row.className = "df-scan-row";

            const meta = document.createElement("div");
            meta.className = "df-scan-meta";
            const nameEl = document.createElement("span");
            nameEl.className = "df-scan-name";
            nameEl.textContent = item.name;
            nameEl.title = item.name;
            const kindEl = document.createElement("span");
            kindEl.className = "df-scan-kind";
            kindEl.textContent = item.kind_label || item.kind;
            meta.appendChild(nameEl);
            meta.appendChild(kindEl);

            const act = document.createElement("div");
            act.className = "df-scan-actions";

            if (item.kind === "doc") {
              if (linkedDocId && item.id === linkedDocId) {
                const linkedTag = document.createElement("span");
                linkedTag.className = "df-linked-text";
                linkedTag.textContent = "Linked Doc";
                act.appendChild(linkedTag);
              } else {
                const linkBtn = document.createElement("button");
                linkBtn.type = "button";
                linkBtn.className = "btn btn-outlined btn-xs";
                const isLinking = dfState.linkingDocId === item.id;
                linkBtn.disabled = Boolean(dfState.linkingDocId) || !canLinkDoc;
                linkBtn.textContent = isLinking ? "Linking…" : "Link as course Doc";
                if (!canLinkDoc) {
                  linkBtn.title = "Create a local authoring folder first so GEMINI.md can store the Doc link";
                }
                linkBtn.addEventListener("click", () => linkScannedDocInModal(item));
                act.appendChild(linkBtn);
              }
            }

            const openA = document.createElement("a");
            openA.className = "btn btn-text btn-xs";
            openA.href = item.url;
            openA.target = "_blank";
            openA.rel = "noopener";
            openA.textContent = "Open ↗";
            act.appendChild(openA);

            row.appendChild(meta);
            row.appendChild(act);
            els.dfScanList.appendChild(row);
          });
        }
      } else {
        els.dfScanList.classList.add("hidden");
      }
    }
  }

  async function openDriveFolderModal(courseCode) {
    if (!courseCode || !els.driveFolderModal) return;
    closeAllTopbarMenus();
    setNotifPopoverOpen(false);

    state.driveFolder = {
      open: true,
      courseCode,
      data: null,
      loading: true,
      saving: false,
      creatingLocal: false,
      scanning: false,
      linkingDocId: "",
      scan: null,
      status: null,
    };
    const course = getCourse(courseCode);
    if (els.dfUrlInput) {
      els.dfUrlInput.value = (course && course.drive_folder && course.drive_folder.folder_url) || "";
    }
    els.driveFolderModal.classList.remove("hidden");
    renderDriveFolderModal();

    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/drive-folder`, { cache: "no-store" });
      const data = await res.json();
      if (!state.driveFolder.open || state.driveFolder.courseCode !== courseCode) return;
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      state.driveFolder.data = data;
      if (els.dfUrlInput) {
        els.dfUrlInput.value = (data.drive_folder && data.drive_folder.folder_url) || "";
      }
    } catch (err) {
      state.driveFolder.status = { kind: "error", text: `Could not load Drive folder details: ${err.message}` };
    } finally {
      state.driveFolder.loading = false;
      renderDriveFolderModal();
      if (els.dfUrlInput) els.dfUrlInput.focus();
    }
  }

  async function saveDriveFolderUrl({ remove = false } = {}) {
    const dfState = state.driveFolder;
    if (!dfState.open || !dfState.courseCode || dfState.saving) return;
    const rawUrl = remove ? "" : (els.dfUrlInput ? els.dfUrlInput.value.trim() : "");
    if (!remove && !rawUrl) {
      dfState.status = { kind: "error", text: "Paste a Google Drive folder URL or ID first." };
      renderDriveFolderModal();
      return;
    }

    dfState.saving = true;
    dfState.status = null;
    renderDriveFolderModal();

    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(dfState.courseCode)}/drive-folder`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder_url: rawUrl }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }
      if (dfState.data) {
        dfState.data.drive_folder = payload.drive_folder;
        if (payload.local_folder_exists && dfState.data.local_folder) {
          dfState.data.local_folder.exists = true;
          if (payload.gemini_path) dfState.data.local_folder.has_gemini_md = true;
        }
      }
      if (els.dfUrlInput) {
        els.dfUrlInput.value = (payload.drive_folder && payload.drive_folder.folder_url) || "";
      }
      if (remove) {
        dfState.scan = null;
        dfState.status = { kind: "ok", text: "Removed Google Drive folder link." };
        showToast("Removed Google Drive folder link");
      } else {
        const msg = payload.gemini_updated
          ? "Saved Google Drive folder and updated GEMINI.md"
          : "Saved Google Drive folder";
        dfState.status = { kind: "ok", text: msg };
        showToast(msg);
      }
      await fetchCourses({ silent: true });
      if (state.currentCourseCode) {
        renderViewerChrome();
        renderNotificationBell();
      } else {
        renderHome();
      }
    } catch (err) {
      dfState.status = { kind: "error", text: err.message || "Could not save Google Drive folder." };
    } finally {
      dfState.saving = false;
      renderDriveFolderModal();
    }
  }

  async function createLocalCourseFolderFromModal() {
    const dfState = state.driveFolder;
    if (!dfState.open || !dfState.courseCode || dfState.creatingLocal) return;
    let track = els.dfTrackSelect ? els.dfTrackSelect.value : "standalone";
    if (track === "__custom__") {
      track = els.dfCustomTrackInput ? els.dfCustomTrackInput.value.trim() : "";
      if (!track) {
        dfState.status = { kind: "error", text: "Enter a learning path slug (for example, agent-security)." };
        renderDriveFolderModal();
        return;
      }
    }

    dfState.creatingLocal = true;
    dfState.status = null;
    renderDriveFolderModal();

    try {
      const folderUrl = els.dfUrlInput ? els.dfUrlInput.value.trim() : "";
      const res = await fetch(`/api/courses/${encodeURIComponent(dfState.courseCode)}/drive-folder/create-local`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ track, folder_url: folderUrl }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }
      if (dfState.data) {
        dfState.data.local_folder = {
          exists: true,
          path: payload.path,
          name: payload.folder_name,
          has_gemini_md: true,
        };
      }
      dfState.status = { kind: "ok", text: `Created ${payload.folder_name} and GEMINI.md.` };
      showToast(`Created ${payload.folder_name} and GEMINI.md`);
      await fetchCourses({ silent: true });
      if (state.currentCourseCode) {
        renderViewerChrome();
        renderNotificationBell();
      } else {
        renderHome();
      }
    } catch (err) {
      dfState.status = { kind: "error", text: err.message || "Could not create local folder." };
    } finally {
      dfState.creatingLocal = false;
      renderDriveFolderModal();
    }
  }

  async function scanDriveFolderInModal() {
    const dfState = state.driveFolder;
    if (!dfState.open || !dfState.courseCode || dfState.scanning) return;
    const rawUrl = els.dfUrlInput ? els.dfUrlInput.value.trim() : "";

    dfState.scanning = true;
    dfState.status = null;
    renderDriveFolderModal();

    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(dfState.courseCode)}/drive-folder/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folder_url: rawUrl }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }
      dfState.scan = payload;
      if (payload.folder_name && dfState.data && dfState.data.drive_folder) {
        dfState.data.drive_folder.folder_name = payload.folder_name;
      }
    } catch (err) {
      dfState.status = { kind: "error", text: err.message || "Could not scan Drive folder." };
    } finally {
      dfState.scanning = false;
      renderDriveFolderModal();
    }
  }

  async function linkScannedDocInModal(item) {
    const dfState = state.driveFolder;
    if (!dfState.open || !dfState.courseCode || !item || !item.id || dfState.linkingDocId) return;

    dfState.linkingDocId = item.id;
    dfState.status = null;
    renderDriveFolderModal();

    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(dfState.courseCode)}/drive-folder/link-doc`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ doc_id: item.id, doc_url: item.url }),
      });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }
      if (dfState.data) {
        dfState.data.linked_gdoc = { doc_id: payload.doc_id, doc_url: payload.doc_url };
      }
      const tabPart = payload.tabs_found
        ? ` (${payload.tabs_matched}/${payload.tabs_found} tabs matched)`
        : "";
      const msg = `Linked “${item.name}” in GEMINI.md${tabPart}`;
      dfState.status = { kind: "ok", text: msg };
      showToast(msg);
      await fetchCourses({ silent: true });
      if (state.currentCourseCode) {
        renderViewerChrome();
        renderNotificationBell();
      }
    } catch (err) {
      dfState.status = { kind: "error", text: err.message || "Could not link Google Doc." };
    } finally {
      dfState.linkingDocId = "";
      renderDriveFolderModal();
    }
  }

  function renderViewerChrome() {
    const course = getCourse(state.currentCourseCode);
    if (!course) {
      navigateHome();
      return;
    }

    els.viewerCourseCode.textContent = course.display_code || course.code;
    els.viewerCourseTitle.textContent = course.title;
    els.courseMapBtn.classList.toggle("hidden", course.entry_type === "learning_path");
    if (els.driveFolderMenuDesc) {
      const hasDrive = Boolean(course.drive_folder && course.drive_folder.linked);
      els.driveFolderMenuDesc.textContent = hasDrive
        ? "Open or update this course's Drive folder"
        : "Link this course's Google Drive folder";
    }
    if (els.githubPublishBadge) {
      const pendingGitFiles = (course.modified_count || 0) + (course.untracked_count || 0);
      els.githubPublishBadge.textContent = String(pendingGitFiles);
      els.githubPublishBadge.classList.toggle("hidden", pendingGitFiles === 0);
    }

    els.viewerStarBtn.classList.toggle("is-starred", course.starred);
    els.viewerStarBtn.title = course.starred
      ? "Unpin from Actively working on"
      : "Pin to Actively working on";
    els.viewerStarBtn.innerHTML = starIconSvg(course.starred);

    els.sidebarMeta.innerHTML = "";
    const countSpan = document.createElement("span");
    countSpan.textContent = `${course.total_page_count} HTML page${course.total_page_count === 1 ? "" : "s"}`;
    els.sidebarMeta.appendChild(countSpan);

    if (course.modified_count > 0) {
      const modSpan = document.createElement("span");
      modSpan.className = "gc-badge gc-badge-edited";
      modSpan.textContent = `${course.modified_html_count || course.modified_count} edited`;
      els.sidebarMeta.appendChild(modSpan);
    }

    const groups = [
      { key: "overview", title: "Overview", items: [] },
      { key: "lesson", title: "Lessons", items: [] },
      { key: "wrapup", title: "Wrap-up & checks", items: [] },
      { key: "extra", title: "Additional pages", items: [] },
      { key: "draft", title: "Drafts & diffs", items: [] },
    ];
    const groupMap = Object.fromEntries(groups.map((g) => [g.key, g]));

    course.pages.forEach((p) => {
      const target = groupMap[p.kind] || groupMap.extra;
      target.items.push(p);
    });

    els.pageNav.innerHTML = "";
    groups.forEach((g) => {
      if (g.items.length === 0) return;
      const wrap = document.createElement("div");

      const heading = document.createElement("div");
      heading.className = "nav-group-label";
      heading.textContent = g.title;
      wrap.appendChild(heading);

      const list = document.createElement("div");
      list.className = "nav-group-list";

      g.items.forEach((page) => {
        const isCurrent = page.filename === state.currentFilename;
        const row = document.createElement("div");
        row.className = "page-row" + (isCurrent ? " is-current" : "");
        row.dataset.filename = page.filename;

        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "page-item" + (isCurrent ? " is-current" : "");
        btn.dataset.filename = page.filename;
        btn.title = `${page.label} (${page.filename})`;

        const badge = document.createElement("span");
        badge.className = "page-badge";
        badge.textContent = page.badge;
        btn.appendChild(badge);

        const label = document.createElement("span");
        label.className = "page-item-label";
        label.textContent = page.label;
        btn.appendChild(label);

        if (page.git_status === "modified" || page.git_status === "added") {
          const dot = document.createElement("span");
          dot.className = "git-dot git-dot-modified";
          dot.title = "Edited locally";
          btn.appendChild(dot);
        } else if (page.git_status === "untracked") {
          const dot = document.createElement("span");
          dot.className = "git-dot git-dot-untracked";
          dot.title = "Untracked file";
          btn.appendChild(dot);
        }

        btn.addEventListener("click", () => {
          selectPage(course.code, page.filename, { pushHash: true });
        });

        const newTabLink = document.createElement("a");
        newTabLink.className = "page-newtab";
        newTabLink.href = page.url;
        newTabLink.target = "_blank";
        newTabLink.rel = "noopener";
        newTabLink.title = `Open ${page.label} in a new tab`;
        newTabLink.setAttribute("aria-label", `Open ${page.label} in a new tab`);
        newTabLink.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7Zm5 16H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2v7Z"/></svg>`;

        row.appendChild(btn);
        row.appendChild(newTabLink);
        list.appendChild(row);
      });

      wrap.appendChild(list);
      els.pageNav.appendChild(wrap);
    });

    updatePageStepper(course);
  }

  function updatePageStepper(course) {
    const pages = course.pages;
    const idx = pages.findIndex((p) => p.filename === state.currentFilename);
    const currentPage = idx >= 0 ? pages[idx] : null;

    els.pagePosition.textContent = idx >= 0 ? `${idx + 1} / ${pages.length}` : `— / ${pages.length}`;
    els.prevPageBtn.disabled = idx <= 0;
    els.nextPageBtn.disabled = idx < 0 || idx >= pages.length - 1;

    if (currentPage) {
      els.openFullscreenLink.href = currentPage.url;
      document.title = `${currentPage.label} — ${course.title} | CLS ID Hub`;
    } else if (state.currentFilename) {
      els.openFullscreenLink.href = getPageUrl(course, state.currentFilename);
      document.title = `${course.title} | CLS ID Hub`;
    }

    els.pageNav.querySelectorAll(".page-row").forEach((row) => {
      const isMatch = row.dataset.filename === state.currentFilename;
      row.classList.toggle("is-current", isMatch);
      const btn = row.querySelector(".page-item");
      if (btn) btn.classList.toggle("is-current", isMatch);
      if (isMatch) {
        row.scrollIntoView({ block: "nearest" });
      }
    });
  }

  function selectPage(courseCode, filename, { pushHash = true, forceReload = false, skipGdocsCheck = false } = {}) {
    const course = getCourse(courseCode);
    if (!course) {
      navigateHome();
      return false;
    }

    const chosen = filename || course.default_page;
    const courseChanged = course.code !== state.currentCourseCode;
    const pageChanged = courseChanged || chosen !== state.currentFilename;
    if (pageChanged || forceReload) {
      if (!confirmDiscardUnsaved({ checkHtml: true, checkInline: true, checkSwap: true, actionLabel: forceReload ? "reload" : "switch pages" })) {
        return false;
      }
      cancelActiveGdocsOp({ userInitiated: false });
      state.inlineEdits.clear();
      updateQuickEditUi();
      if (state.swapSession) {
        clearSwapSession({ restoreDom: false });
      }
      if (pageChanged) {
        exitGdocsVisualReview({ rerenderMarkdown: false });
        state.viewerSyncError = null;
        renderViewerSyncErrorBanner();
        state.htmlData = null;
        state.htmlDraft = "";
        state.reviewCaptured = null;
        updateHtmlDirtyUi();
      }
    }

    state.currentCourseCode = course.code;
    state.currentFilename = chosen;

    leaveBlueprintPage();
    els.homeView.classList.add("hidden");
    els.viewerView.classList.remove("hidden");

    if (course.has_markdown && state.splitOpen && state.sidebarOpen && !state.sidebarAutoCollapsed) {
      state.sidebarOpenBeforeSplit = true;
      state.sidebarOpen = false;
      state.sidebarAutoCollapsed = true;
    } else if (!course.has_markdown && state.sidebarAutoCollapsed) {
      state.sidebarOpen = state.sidebarOpenBeforeSplit;
      state.sidebarAutoCollapsed = false;
    }
    applySidebarState();

    const targetUrl = getPageUrl(course, chosen);
    const frameSrc = forceReload ? `${targetUrl}?t=${Date.now()}` : targetUrl;

    let currentFramePath = "";
    try {
      currentFramePath = els.pageFrame.contentWindow.location.pathname;
    } catch (_) {
      currentFramePath = "";
    }

    if (forceReload || currentFramePath !== targetUrl) {
      state.currentPageMtime = null;
      state.currentPageMtimeKey = "";
      els.frameLoadingBar.classList.remove("hidden");
      els.pageFrame.src = frameSrc;
      syncPageMtime(course.code, chosen, { reloadIfChanged: false });
    } else {
      syncPageMtime(course.code, chosen, { reloadIfChanged: true, showNotice: false });
    }

    renderViewerChrome();
    syncSplitScreenView(course, { forceReloadMd: forceReload, resetOverride: !forceReload });
    if (!skipGdocsCheck) {
      checkGdocsForCurrentPage({ manual: false, force: pageChanged || forceReload });
    }

    if (courseChanged || state.blueprint.courseCode !== course.code) {
      fetchBlueprintReview(course.code);
    } else {
      renderNotificationBell();
    }

    if (courseChanged || !state.reviewsData || state.reviewsData.course_code !== course.code) {
      fetchCourseReviews(course.code);
    } else if (state.reviewDrawerOpen) {
      renderReviewDrawer();
    }

    if (state.htmlEditOpen) {
      loadHtmlSource(course.code, chosen, { forceReload: forceReload || pageChanged });
    }

    if (pushHash) {
      const nextHash = `#/course/${encodeURIComponent(course.code)}/${encodeURIComponent(chosen)}`;
      if (window.location.hash !== nextHash) {
        window.history.pushState(null, "", nextHash);
      }
    }
    return true;
  }

  function openCourse(courseCode, filename) {
    setHomeNotifPopoverOpen(false);
    setAutostartPopoverOpen(false);
    selectPage(courseCode, filename, { pushHash: true });
  }

  function navigateHome() {
    if (!confirmDiscardUnsaved({ checkHtml: true, checkInline: true, checkSwap: true, actionLabel: "return to courses" })) {
      return;
    }
    state.currentCourseCode = null;
    state.currentFilename = null;
    state.currentPageMtime = null;
    state.currentPageMtimeKey = "";
    detachGitScrollSync();
    state.gitCompare.info = null;
    state.gitCompare.loadedUrl = "";
    state.markdownData = null;
    state.htmlData = null;
    state.htmlDraft = "";
    state.gdocsCheck = null;
    cancelActiveGdocsOp({ userInitiated: false });
    state.gdocsChecking = false;
    state.gdocsSyncing = false;
    state.viewerSyncError = null;
    renderViewerSyncErrorBanner();
    exitGdocsVisualReview({ rerenderMarkdown: false });
    setNotifPopoverOpen(false);
    closeAllTopbarMenus();
    leaveBlueprintPage();
    renderNotificationBell();
    state.inlineEdits.clear();
    state.quickEditOpen = false;
    state.swapSession = null;
    state.swapPickMode = false;
    state.swapDrawerOpen = false;
    state.reviewPickMode = false;
    state.reviewCaptured = null;
    state.reviewsData = null;
    state.htmlEditOpen = false;
    els.editHtmlBtn.classList.remove("is-active");
    els.editHtmlBtn.setAttribute("aria-pressed", "false");
    els.htmlEditorPane.classList.add("hidden");
    els.previewFrameShell.classList.remove("hidden");
    els.pickReviewBar.classList.add("hidden");
    els.swapCompBar.classList.add("hidden");
    els.swapDrawer.classList.add("hidden");
    setReviewDrawerOpen(false, { announce: false });
    updateSwapControlsUi();
    updateQuickEditUi();
    updateHtmlDirtyUi();
    els.frameLoadingBar.classList.add("hidden");
    els.pageFrame.src = "about:blank";
    if (window.location.hash && window.location.hash !== "#/") {
      window.history.pushState(null, "", "#/");
    }
    renderHome();
    fetchWorkTracker({ silent: true });
  }

  function applyRouteFromHash() {
    const hash = window.location.hash || "#/";
    const bpMatch = hash.match(/^#\/blueprint\/([^/]+)\/?$/);
    if (bpMatch) {
      const code = decodeURIComponent(bpMatch[1]);
      const course = getCourse(code);
      if (course) {
        openBlueprintPage(course.code, { pushHash: false });
        return;
      }
    }
    const match = hash.match(/^#\/course\/([^/]+)(?:\/(.+))?$/);
    if (match) {
      const code = decodeURIComponent(match[1]);
      const file = match[2] ? decodeURIComponent(match[2]) : null;
      const course = getCourse(code);
      if (course) {
        selectPage(course.code, file || course.default_page, { pushHash: false });
        return;
      }
    }
    state.currentCourseCode = null;
    state.currentFilename = null;
    state.currentPageMtime = null;
    state.currentPageMtimeKey = "";
    detachGitScrollSync();
    state.gitCompare.info = null;
    state.gitCompare.loadedUrl = "";
    renderHome();
    fetchWorkTracker({ silent: true });
  }

  els.pageFrame.addEventListener("load", () => {
    els.frameLoadingBar.classList.add("hidden");
    if (!state.currentCourseCode) return;
    try {
      const loc = els.pageFrame.contentWindow.location;
      if (!loc || loc.href === "about:blank") return;
      const pathname = decodeURIComponent(loc.pathname);
      let loadedCode = "";
      let loadedFile = "";
      const mPath = pathname.match(/^\/course_content\/paths\/([^/]+)\/([^/]+\.html)$/i);
      const mCourse = pathname.match(/^\/course_content\/([^/]+)\/([^/]+\.html)$/i);
      if (mPath) {
        loadedCode = `path--${mPath[1]}`;
        loadedFile = mPath[2];
      } else if (mCourse) {
        loadedCode = mCourse[1];
        loadedFile = mCourse[2];
      } else {
        els.openFullscreenLink.href = loc.pathname + loc.search + loc.hash;
        return;
      }
      const course = getCourse(loadedCode);
      if (!course) return;

      const courseChanged = loadedCode !== state.currentCourseCode;
      const fileChanged = loadedFile !== state.currentFilename;
      if (courseChanged || fileChanged) {
        state.currentCourseCode = loadedCode;
        state.currentFilename = loadedFile;
        state.htmlData = null;
        state.htmlDraft = "";
        state.inlineEdits.clear();
        state.swapSession = null;
        state.reviewCaptured = null;
        updateSwapControlsUi();
        renderSwapDrawer();
        updateQuickEditUi();
        updateHtmlDirtyUi();
        const nextHash = `#/course/${encodeURIComponent(loadedCode)}/${encodeURIComponent(loadedFile)}`;
        if (window.location.hash !== nextHash) {
          window.history.replaceState(null, "", nextHash);
        }
        if (courseChanged) {
          renderViewerChrome();
          fetchCourseReviews(loadedCode);
          fetchBlueprintReview(loadedCode);
        } else {
          updatePageStepper(course);
          if (state.reviewDrawerOpen) renderReviewDrawer();
          renderNotificationBell();
        }
        syncSplitScreenView(course, { resetOverride: true });
        state.gdocsCheck = null;
        checkGdocsForCurrentPage({ manual: false, force: true });
      }
      installIframeOverlayBridge();
      if (state.splitOpen && getEffectiveSplitLeftMode(course) === "github") {
        attachGitScrollSync();
      }
    } catch (_) {
      // Ignore cross-origin navigations
    }
  });

  if (els.gitOriginalFrame) {
    els.gitOriginalFrame.addEventListener("load", () => {
      if (!state.splitOpen || !state.currentCourseCode) return;
      const course = getCourse(state.currentCourseCode);
      if (getEffectiveSplitLeftMode(course) === "github") {
        attachGitScrollSync();
      }
    });
  }

  if (els.splitModeMd) els.splitModeMd.addEventListener("click", () => setSplitLeftMode("markdown"));
  if (els.splitModeGit) els.splitModeGit.addEventListener("click", () => setSplitLeftMode("github"));
  if (els.gitRefSelect) {
    els.gitRefSelect.addEventListener("change", () => {
      state.gitCompare.ref = els.gitRefSelect.value || "upstream";
      try {
        window.localStorage.setItem("crh-git-compare-ref", state.gitCompare.ref);
      } catch (_) {}
      const course = getCourse(state.currentCourseCode);
      if (course) loadGitOriginalForCurrentPage(course, { forceReload: true });
    });
  }
  if (els.gitSyncScrollCb) {
    els.gitSyncScrollCb.addEventListener("change", () => {
      state.gitCompare.syncScroll = Boolean(els.gitSyncScrollCb.checked);
      try {
        window.localStorage.setItem("crh-git-sync-scroll", String(state.gitCompare.syncScroll));
      } catch (_) {}
      if (state.gitCompare.syncScroll) {
        attachGitScrollSync();
        showToast("Synchronized scrolling on");
      } else {
        showToast("Synchronized scrolling paused");
      }
    });
  }
  window.addEventListener("resize", () => {
    if (state.splitOpen && state.currentCourseCode) {
      const course = getCourse(state.currentCourseCode);
      if (getEffectiveSplitLeftMode(course) === "github") {
        recomputeGitScrollAnchors();
      }
    }
  });

  els.refreshBtn.addEventListener("click", async () => {
    const [ok] = await Promise.all([fetchCourses(), fetchWorkTracker({ silent: true })]);
    renderHome();
    if (ok) showToast("Repository and jobs refreshed");
  });

  [els.wtFilterActive, els.wtFilterPaused, els.wtFilterClosed, els.wtFilterAll].forEach((btn) => {
    if (!btn) return;
    btn.addEventListener("click", () => {
      state.workTracker.statusFilter = btn.dataset.wtFilter || "active";
      renderWorkTracker();
    });
  });

  if (els.wtNewJobBtn) els.wtNewJobBtn.addEventListener("click", () => openJobModal(null));
  if (els.wtEmptyAddBtn) els.wtEmptyAddBtn.addEventListener("click", () => openJobModal(null));
  if (els.jobModalClose) els.jobModalClose.addEventListener("click", closeJobModal);
  if (els.jobCancelBtn) els.jobCancelBtn.addEventListener("click", closeJobModal);
  if (els.wtScopeDesk) els.wtScopeDesk.addEventListener("click", () => setWorkTrackerDeskScope("active"));
  if (els.wtScopeAll) els.wtScopeAll.addEventListener("click", () => setWorkTrackerDeskScope("all"));
  if (els.wtViewFocus) els.wtViewFocus.addEventListener("click", () => setWorkTrackerViewMode("focus"));
  if (els.wtViewJobs) els.wtViewJobs.addEventListener("click", () => setWorkTrackerViewMode("jobs"));

  if (els.gcmpCloseBtn) els.gcmpCloseBtn.addEventListener("click", closeGdocsCompareModal);
  if (els.gcmpCancelBtn) els.gcmpCancelBtn.addEventListener("click", closeGdocsCompareModal);
  if (els.gcmpExpandBtn) {
    els.gcmpExpandBtn.addEventListener("click", () => {
      if (!els.gcmpPanel) return;
      const wide = els.gcmpPanel.classList.toggle("is-wide");
      els.gcmpExpandBtn.textContent = wide ? "Half screen" : "Expand wider";
    });
  }
  if (els.gdocsCompareModal) {
    els.gdocsCompareModal.addEventListener("click", (e) => {
      if (e.target === els.gdocsCompareModal) closeGdocsCompareModal();
    });
  }
  if (els.gcmpDiffOnly) els.gcmpDiffOnly.addEventListener("change", renderGdocsCompareTable);
  if (els.gcmpKeepLocalBtn) els.gcmpKeepLocalBtn.addEventListener("click", () => resolveGdocsCompareConflict("local"));
  if (els.gcmpKeepRemoteBtn) els.gcmpKeepRemoteBtn.addEventListener("click", () => resolveGdocsCompareConflict("remote"));

  if (els.docprevCloseBtn) els.docprevCloseBtn.addEventListener("click", closeDocPreviewModal);
  if (els.docprevDoneBtn) els.docprevDoneBtn.addEventListener("click", closeDocPreviewModal);
  if (els.docPreviewModal) {
    els.docPreviewModal.addEventListener("click", (e) => {
      if (e.target === els.docPreviewModal) closeDocPreviewModal();
    });
  }
  if (els.docprevModeFormatted) {
    els.docprevModeFormatted.addEventListener("click", () => {
      if (state.workTracker.docPreview) {
        state.workTracker.docPreview.mode = "formatted";
        renderDocPreviewBody();
      }
    });
  }
  if (els.docprevModeRaw) {
    els.docprevModeRaw.addEventListener("click", () => {
      if (state.workTracker.docPreview) {
        state.workTracker.docPreview.mode = "raw";
        renderDocPreviewBody();
      }
    });
  }
  if (els.docprevCopyBtn) {
    els.docprevCopyBtn.addEventListener("click", async () => {
      const dp = state.workTracker.docPreview;
      if (!dp || !dp.content) return;
      const ok = await copyTextToClipboard(dp.content, "Copy document text:");
      if (ok) showToast("Copied full text to clipboard");
    });
  }

  if (els.jobForm) els.jobForm.addEventListener("submit", saveJobModal);

  if (els.homeJetskiSplitBtn) {
    els.homeJetskiSplitBtn.addEventListener("click", async () => {
      const linkedJob = (state.workTracker.jobs || []).find((j) => j.status === "active" && j.conversation_id)
        || (state.workTracker.jobs || []).find((j) => j.conversation_id);
      if (linkedJob && linkedJob.conversation_id) {
        openChatSplitBesideHub(linkedJob.conversation_id);
        return;
      }
      if (window.sidecar && window.sidecar.conversationId) {
        openChatSplitBesideHub(window.sidecar.conversationId);
        return;
      }
      const firstActive = (state.workTracker.jobs || []).find((j) => j.status === "active");
      if (firstActive) {
        await sendToJetskiForJobOrTask({ job: firstActive, mode: "linked" });
      }
    });
  }

  if (els.tdCloseBtn) els.tdCloseBtn.addEventListener("click", closeTaskDrawer);
  if (els.taskDrawerBackdrop) {
    els.taskDrawerBackdrop.addEventListener("click", (e) => {
      if (e.target === els.taskDrawerBackdrop) closeTaskDrawer();
    });
  }
  if (els.tdStateSelect) {
    els.tdStateSelect.addEventListener("change", () => {
      const pair = getActiveDrawerPair();
      if (!pair) return;
      handleUpdateTaskFields(pair.job.id, pair.task.id, { state: els.tdStateSelect.value, author: "user" });
    });
  }
  if (els.tdToggleDoneBtn) {
    els.tdToggleDoneBtn.addEventListener("click", () => {
      const pair = getActiveDrawerPair();
      if (!pair) return;
      const nextDone = !pair.task.done;
      handleUpdateTaskFields(
        pair.job.id,
        pair.task.id,
        { done: nextDone, author: "user" },
        nextDone ? "Task marked complete" : "Task reopened"
      );
    });
  }
  if (els.tdSaveSummaryBtn) {
    els.tdSaveSummaryBtn.addEventListener("click", async () => {
      const pair = getActiveDrawerPair();
      if (!pair) return;
      els.tdSaveSummaryBtn.disabled = true;
      const ok = await handleUpdateTaskFields(pair.job.id, pair.task.id, {
        completed_summary: els.tdCompletedInput.value.trim(),
        outstanding_summary: els.tdOutstandingInput.value.trim(),
        author: "user",
      });
      els.tdSaveSummaryBtn.disabled = false;
      if (ok) {
        els.tdSummaryStatus.textContent = "Saved";
        setTimeout(() => {
          if (els.tdSummaryStatus) els.tdSummaryStatus.textContent = "";
        }, 2200);
      }
    });
  }
  if (els.tdNoteForm) {
    els.tdNoteForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const pair = getActiveDrawerPair();
      if (!pair) return;
      const val = els.tdNoteInput.value.trim();
      if (!val) return;
      els.tdNoteInput.disabled = true;
      els.tdNoteSubmit.disabled = true;
      const ok = await handleAddTaskHistoryNote(pair.job.id, pair.task.id, val);
      if (ok) els.tdNoteInput.value = "";
      els.tdNoteInput.disabled = false;
      els.tdNoteSubmit.disabled = false;
    });
  }
  if (els.tdJetskiSendBtn) {
    els.tdJetskiSendBtn.addEventListener("click", async () => {
      const pair = getActiveDrawerPair();
      if (!pair) return;
      const note = els.tdJetskiInput.value.trim();
      els.tdJetskiSendBtn.disabled = true;
      const ok = await sendToJetskiForJobOrTask({ job: pair.job, task: pair.task, customNote: note, mode: "linked" });
      els.tdJetskiSendBtn.disabled = false;
      if (ok) els.tdJetskiInput.value = "";
    });
  }
  if (els.tdJetskiOpenBtn) {
    els.tdJetskiOpenBtn.addEventListener("click", () => {
      const pair = getActiveDrawerPair();
      if (!pair) return;
      const cid = pair.task.conversation_id || pair.job.conversation_id;
      if (cid) openChatSplitBesideHub(cid);
    });
  }
  if (els.tdJetskiCurrentBtn) {
    els.tdJetskiCurrentBtn.addEventListener("click", async () => {
      const pair = getActiveDrawerPair();
      if (!pair) return;
      const note = els.tdJetskiInput.value.trim();
      els.tdJetskiCurrentBtn.disabled = true;
      const ok = await sendToJetskiForJobOrTask({ job: pair.job, task: pair.task, customNote: note, mode: "current" });
      els.tdJetskiCurrentBtn.disabled = false;
      if (ok) els.tdJetskiInput.value = "";
    });
  }
  if (els.tdJetskiNewBtn) {
    els.tdJetskiNewBtn.addEventListener("click", async () => {
      const pair = getActiveDrawerPair();
      if (!pair) return;
      const note = els.tdJetskiInput.value.trim();
      els.tdJetskiNewBtn.disabled = true;
      const ok = await sendToJetskiForJobOrTask({ job: pair.job, task: pair.task, customNote: note, mode: "new" });
      els.tdJetskiNewBtn.disabled = false;
      if (ok) els.tdJetskiInput.value = "";
    });
  }
  if (els.tdJobPauseBtn) {
    els.tdJobPauseBtn.addEventListener("click", () => {
      const pair = getActiveDrawerPair();
      if (!pair) return;
      const nextSt = pair.job.status === "paused" ? "active" : "paused";
      handleJobStatusChange(pair.job.id, nextSt);
    });
  }
  if (els.tdJobCloseBtn) {
    els.tdJobCloseBtn.addEventListener("click", () => {
      const pair = getActiveDrawerPair();
      if (!pair) return;
      const nextSt = pair.job.status === "closed" ? "active" : "closed";
      handleJobStatusChange(pair.job.id, nextSt);
    });
  }
  if (els.jobModal) {
    els.jobModal.addEventListener("click", (e) => {
      if (e.target === els.jobModal) closeJobModal();
    });
  }

  els.courseSearch.addEventListener("input", (e) => {
    state.searchQuery = e.target.value;
    renderHome();
  });

  els.filterActiveBtn.addEventListener("click", () => {
    state.filterMode = "active";
    renderHome();
  });

  els.filterAllBtn.addEventListener("click", () => {
    state.filterMode = "all";
    renderHome();
  });

  els.expandAllBtn.addEventListener("click", () => {
    state.filterMode = "all";
    renderHome();
  });

  els.showAllFromEmpty.addEventListener("click", () => {
    state.filterMode = "all";
    renderHome();
  });

  els.backHomeBtn.addEventListener("click", async () => {
    if (!confirmDiscardUnsaved({ checkHtml: true, checkInline: true, checkSwap: true, actionLabel: "return to courses" })) {
      return;
    }
    state.markdownData = null;
    state.htmlData = null;
    state.htmlDraft = "";
    state.gdocsCheck = null;
    cancelActiveGdocsOp({ userInitiated: false });
    state.gdocsChecking = false;
    state.gdocsSyncing = false;
    state.viewerSyncError = null;
    renderViewerSyncErrorBanner();
    exitGdocsVisualReview({ rerenderMarkdown: false });
    setNotifPopoverOpen(false);
    closeAllTopbarMenus();
    leaveBlueprintPage();
    renderNotificationBell();
    state.inlineEdits.clear();
    state.swapSession = null;
    await Promise.all([fetchCourses({ silent: true }), fetchWorkTracker({ silent: true, skipIfUnchanged: true })]);
    navigateHome();
  });

  els.quickEditBtn.addEventListener("click", () => {
    if (state.quickEditOpen && hasUnsavedInline()) {
      openQuickEditDiffModal();
      return;
    }
    setQuickEditOpen(!state.quickEditOpen, { announce: true });
  });

  els.swapCompBtn.addEventListener("click", () => {
    if (state.swapDrawerOpen) {
      setSwapDrawerOpen(false, { announce: false });
    } else {
      setSwapDrawerOpen(true, { announce: true, enablePick: true });
    }
  });
  els.swapDrawerClose.addEventListener("click", () => setSwapDrawerOpen(false, { announce: false }));
  els.swapDrawerPickBtn.addEventListener("click", () => {
    setSwapPickMode(!state.swapPickMode, { announce: true });
  });
  els.swapCompExitBtn.addEventListener("click", () => setSwapPickMode(false, { announce: false }));
  els.swapRestoreOriginalBtn.addEventListener("click", () => restoreSwapOriginal({ announce: true }));
  els.swapResetBtn.addEventListener("click", () => restoreSwapOriginal({ announce: true }));
  els.swapSaveBtn.addEventListener("click", openSwapDiffModal);
  els.swapQueueBtn.addEventListener("click", async () => {
    const sess = state.swapSession;
    const comp = sess && sess.lastPreview && sess.lastPreview.target_component;
    if (!comp) return;
    await queueComponentSwapForJetski(comp);
  });
  [els.swapTabLive, els.swapTabCatalog].forEach((btn) => {
    btn.addEventListener("click", () => {
      state.swapTab = btn.dataset.swapTab || "live";
      renderSwapDrawer();
    });
  });

  // Catalog modal events
  els.catalogModalClose.addEventListener("click", closeCatalogPreviewModal);
  els.catalogCancelBtn.addEventListener("click", closeCatalogPreviewModal);
  els.catalogModal.addEventListener("click", (e) => {
    if (e.target === els.catalogModal) closeCatalogPreviewModal();
  });
  els.catalogQueueBtn.addEventListener("click", async () => {
    const w = state.catalogModalWidget;
    if (!w) return;
    await queueComponentSwapForJetski(w);
    closeCatalogPreviewModal();
  });

  // Clicking "Swap preview" inside any *[Component ...]* note in Rendered Markdown
  els.markdownRendered.addEventListener("click", (e) => {
    const btn = e.target && e.target.closest ? e.target.closest(".md-component-swap-btn") : null;
    if (!btn) return;
    const idx = Number(btn.dataset.mdCompIdx);
    if (Number.isFinite(idx)) {
      jumpToMarkdownComponentSwap(idx);
    }
  });

  if (els.quickEditBoldBtn) {
    els.quickEditBoldBtn.addEventListener("mousedown", (e) => e.preventDefault());
    els.quickEditBoldBtn.addEventListener("click", () => toggleQuickEditBold());
  }
  if (els.quickEditLinkBtn) {
    els.quickEditLinkBtn.addEventListener("mousedown", (e) => e.preventDefault());
    els.quickEditLinkBtn.addEventListener("click", () => {
      if (quickEditSession.linkPopoverOpen) {
        closeQuickEditLinkPopover({ restoreFocus: true });
      } else {
        openQuickEditLinkPopover();
      }
    });
  }
  if (els.quickEditLinkForm) {
    els.quickEditLinkForm.addEventListener("submit", applyQuickEditLinkFromPopover);
  }
  if (els.quickEditLinkRemove) {
    els.quickEditLinkRemove.addEventListener("click", removeQuickEditLinkFromPopover);
  }
  if (els.quickEditLinkCancel) {
    els.quickEditLinkCancel.addEventListener("click", () => closeQuickEditLinkPopover({ restoreFocus: true }));
  }
  if (els.quickEditLinkPopover) {
    els.quickEditLinkPopover.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeQuickEditLinkPopover({ restoreFocus: true });
      }
    });
  }
  document.addEventListener("mousedown", (e) => {
    if (!quickEditSession.linkPopoverOpen || !els.quickEditLinkPopover) return;
    if (
      els.quickEditLinkPopover.contains(e.target) ||
      (els.quickEditLinkBtn && els.quickEditLinkBtn.contains(e.target))
    ) {
      return;
    }
    closeQuickEditLinkPopover({ restoreFocus: false });
  });

  els.quickEditRevertBtn.addEventListener("click", () => revertInlineEdits({ confirm: true }));
  els.quickEditSaveBtn.addEventListener("click", openQuickEditDiffModal);
  els.quickEditDoneBtn.addEventListener("click", () => {
    closeQuickEditLinkPopover({ restoreFocus: false });
    if (quickEditSession.activeEl) {
      commitEditableEl(quickEditSession.activeEl);
    }
    if (hasUnsavedInline()) {
      if (!window.confirm("Exit Quick Edit and discard your unsaved inline changes?")) return;
      revertInlineEdits({ confirm: false, silent: true });
    }
    setQuickEditOpen(false, { announce: false });
  });

  els.reviewQueueBtn.addEventListener("click", () => {
    setReviewDrawerOpen(!state.reviewDrawerOpen, { announce: false });
  });
  els.reviewDrawerClose.addEventListener("click", () => setReviewDrawerOpen(false, { announce: false }));
  els.reviewPickBtn.addEventListener("click", () => setReviewPickMode(!state.reviewPickMode, { announce: true }));
  els.pickReviewCancelBtn.addEventListener("click", () => setReviewPickMode(false, { announce: false }));
  els.reviewClearContextBtn.addEventListener("click", () => {
    state.reviewCaptured = null;
    renderReviewCapturedContext();
  });

  [els.reviewStatusOpen, els.reviewStatusResolved].forEach((btn) => {
    btn.addEventListener("click", () => {
      state.reviewStatusFilter = btn.dataset.reviewStatus || "open";
      renderReviewDrawer();
    });
  });

  [els.reviewScopePage, els.reviewScopeCourse].forEach((btn) => {
    btn.addEventListener("click", () => {
      state.reviewScopeFilter = btn.dataset.reviewScope || "course";
      renderReviewDrawer();
    });
  });

  els.reviewAddBtn.addEventListener("click", () => addReviewItemFromComposer());
  els.reviewNoteInput.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      addReviewItemFromComposer();
    }
  });
  els.copyJetskiPromptBtn.addEventListener("click", copyJetskiPrompt);

  els.toggleSidebarBtn.addEventListener("click", () => {
    state.sidebarOpen = !state.sidebarOpen;
    applySidebarState();
  });

  els.splitToggleBtn.addEventListener("click", () => {
    setSplitOpen(!state.splitOpen, { announce: true });
  });

  els.editHtmlBtn.addEventListener("click", () => {
    setHtmlEditOpen(!state.htmlEditOpen, { announce: true });
  });

  els.htmlPreviewBtn.addEventListener("click", () => {
    setHtmlEditOpen(false, { announce: false });
  });

  els.markdownFileSelect.addEventListener("change", () => {
    const course = getCourse(state.currentCourseCode);
    const chosenMd = els.markdownFileSelect.value;
    if (!course || !chosenMd) return;
    if (state.gdocsReview && state.gdocsReview.mdFile !== chosenMd) {
      exitGdocsVisualReview({ rerenderMarkdown: false });
    }
    const currentPage = course.pages.find((p) => p.filename === state.currentFilename);
    const matchedMd = (currentPage && currentPage.markdown_file) || "";
    state.manualMarkdownOverride = chosenMd !== matchedMd;
    loadMarkdownFile(course, chosenMd, { scrollTop: true });
  });

  els.markdownMatchBtn.addEventListener("click", () => {
    const course = getCourse(state.currentCourseCode);
    if (!course) return;
    const currentPage = course.pages.find((p) => p.filename === state.currentFilename);
    const matchedMd = (currentPage && currentPage.markdown_file) || "";
    if (!matchedMd) return;
    state.manualMarkdownOverride = false;
    loadMarkdownFile(course, matchedMd, { scrollTop: true });
  });

  // HTML editor events
  els.htmlEditor.addEventListener("input", () => {
    state.htmlDraft = els.htmlEditor.value;
    updateHtmlDirtyUi();
    if (els.htmlFindInput.value) {
      refreshFindMatches("html", { jump: false });
    }
  });

  els.htmlEditor.addEventListener("keydown", (e) => handleEditorKeydown(e));

  els.htmlRevertBtn.addEventListener("click", revertHtmlEdits);
  els.htmlSaveBtn.addEventListener("click", () => openDiffModal());
  els.htmlDraftBackBtn.addEventListener("click", () => setHtmlEditOpen(true, { announce: false }));
  els.htmlDraftRevertBtn.addEventListener("click", revertHtmlEdits);
  els.htmlDraftSaveBtn.addEventListener("click", () => openDiffModal());

  // HTML Find bar
  els.htmlFindInput.addEventListener("input", () => refreshFindMatches("html", { jump: true }));
  els.htmlFindInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      jumpToFindMatch("html", e.shiftKey ? -1 : 1, { focusEditor: false });
    } else if (e.key === "Escape") {
      els.htmlEditor.focus();
    }
  });
  els.htmlFindPrev.addEventListener("click", () => jumpToFindMatch("html", -1));
  els.htmlFindNext.addEventListener("click", () => jumpToFindMatch("html", 1));

  // Diff modal events
  els.diffModalClose.addEventListener("click", closeDiffModal);
  els.diffCancelBtn.addEventListener("click", closeDiffModal);
  els.diffConfirmBtn.addEventListener("click", () => executeSaveFromDiff({ force: false }));
  els.diffModal.addEventListener("click", (e) => {
    if (e.target === els.diffModal) closeDiffModal();
  });

  // Conflict modal events
  els.conflictModalClose.addEventListener("click", closeConflictModal);
  els.conflictModal.addEventListener("click", (e) => {
    if (e.target === els.conflictModal) closeConflictModal();
  });

  // =========================================================================
  // COURSE MAP BUILDER (COLUMNS A–D -> DUPLICATE TEMPLATE TAB IN SHEETS)
  // =========================================================================
  function setCourseMapStatus(kind, message, linkUrl = "", linkLabel = "Open new tab ↗") {
    if (!message) {
      els.cmapStatusBanner.classList.add("hidden");
      els.cmapStatusBanner.classList.remove("is-success", "is-error");
      els.cmapStatusText.textContent = "";
      els.cmapStatusLink.classList.add("hidden");
      return;
    }
    els.cmapStatusBanner.classList.remove("hidden", "is-success", "is-error");
    if (kind === "success") els.cmapStatusBanner.classList.add("is-success");
    if (kind === "error") els.cmapStatusBanner.classList.add("is-error");
    els.cmapStatusText.textContent = message;
    if (linkUrl) {
      els.cmapStatusLink.href = linkUrl;
      els.cmapStatusLink.textContent = linkLabel;
      els.cmapStatusLink.classList.remove("hidden");
    } else {
      els.cmapStatusLink.classList.add("hidden");
    }
  }

  function setCourseMapFooterError(msg) {
    if (!msg) {
      els.cmapFooterError.textContent = "";
      els.cmapFooterError.classList.add("hidden");
    } else {
      els.cmapFooterError.textContent = msg;
      els.cmapFooterError.classList.remove("hidden");
    }
  }

  function updateCourseMapHeaderLink() {
    const url = (els.cmapSheetUrl.value || "").trim();
    const isSheet = url.includes("docs.google.com/spreadsheets/d/");
    if (isSheet) {
      els.cmapOpenSheetLink.href = url;
      els.cmapOpenSheetLink.classList.remove("hidden");
    } else {
      els.cmapOpenSheetLink.classList.add("hidden");
    }
  }

  function renderCourseMapTargetSelect(selectedId, selectedTitle) {
    const sheets = state.courseMap.sheets || [];
    els.cmapTargetSelect.innerHTML = "";
    if (sheets.length > 0) {
      sheets.forEach((sh) => {
        const opt = document.createElement("option");
        opt.value = String(sh.sheet_id);
        opt.textContent = sh.title;
        if (
          (selectedId !== null && selectedId !== undefined && Number(selectedId) === Number(sh.sheet_id)) ||
          (selectedTitle && sh.title.toLowerCase() === selectedTitle.toLowerCase())
        ) {
          opt.selected = true;
        }
        els.cmapTargetSelect.appendChild(opt);
      });
    } else if (selectedTitle || selectedId !== null) {
      const opt = document.createElement("option");
      opt.value = selectedId !== null && selectedId !== undefined ? String(selectedId) : "";
      opt.textContent = selectedTitle || `Tab #${selectedId}`;
      opt.selected = true;
      els.cmapTargetSelect.appendChild(opt);
    } else {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Paste a Google Sheet URL and click Load tabs";
      els.cmapTargetSelect.appendChild(opt);
    }
  }

  function renderCourseMapMetadataGrid(container, rows, { longKeys = [] } = {}) {
    container.innerHTML = "";
    const longSet = new Set(longKeys);
    rows.forEach((row) => {
      const field = document.createElement("label");
      const isLong = longSet.has(row.key);
      field.className = "cmap-field" + (isLong ? " cmap-field--full" : "");

      const lbl = document.createElement("span");
      lbl.className = "cmap-field-label";
      lbl.textContent = row.label.replace(/:$/, "");
      field.appendChild(lbl);

      if (isLong) {
        const ta = document.createElement("textarea");
        ta.className = "cmap-textarea";
        ta.rows = row.key === "course_description" ? 3 : 2;
        ta.value = row.value || "";
        ta.addEventListener("input", () => {
          row.value = ta.value;
        });
        field.appendChild(ta);
      } else {
        const inp = document.createElement("input");
        inp.className = "cmap-input";
        inp.type = "text";
        inp.value = row.value || "";
        inp.addEventListener("input", () => {
          row.value = inp.value;
        });
        field.appendChild(inp);
      }
      container.appendChild(field);
    });
  }

  function renderCourseMapObjectives(container, list, { labelPrefix = "Course Objectives", showLen = true } = {}) {
    container.innerHTML = "";
    if (!list.length) {
      const empty = document.createElement("p");
      empty.className = "cmap-section-hint";
      empty.textContent = "No objectives yet. Select + Add objective to create an objective.";
      container.appendChild(empty);
      return;
    }
    list.forEach((text, idx) => {
      const row = document.createElement("div");
      row.className = "cmap-objective-row";

      const lbl = document.createElement("span");
      lbl.className = "cmap-objective-label";
      lbl.textContent = labelPrefix.endsWith("#")
        ? `${labelPrefix}${idx + 1}:`
        : `${labelPrefix} ${idx + 1}:`;
      row.appendChild(lbl);

      const inp = document.createElement("input");
      inp.className = "cmap-input";
      inp.type = "text";
      inp.value = text || "";
      row.appendChild(inp);

      let lenBadge = null;
      if (showLen) {
        lenBadge = document.createElement("span");
        lenBadge.className = "cmap-len-pill";
        lenBadge.title = "Column D character count (=LEN)";
        lenBadge.textContent = `${(text || "").length} chars`;
        row.appendChild(lenBadge);
      }

      inp.addEventListener("input", () => {
        list[idx] = inp.value;
        if (lenBadge) {
          lenBadge.textContent = `${inp.value.length} chars`;
        }
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "cmap-row-btn cmap-row-btn--danger";
      delBtn.title = "Remove objective";
      delBtn.setAttribute("aria-label", `Remove objective ${idx + 1}`);
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        list.splice(idx, 1);
        renderCourseMapObjectives(container, list, { labelPrefix, showLen });
        if (!showLen) {
          els.cmapModObjCount.textContent = String(list.length);
        }
      });
      row.appendChild(delBtn);

      container.appendChild(row);
    });
  }

  function renderCourseMapItemsTable() {
    const draft = state.courseMap.draft;
    if (!draft || !draft.module) return;
    const items = draft.module.items || [];
    const statusOpts = draft.status_options || ["Net new content", "Reuse existing content", "Edit existing content", "N/A", ""];

    els.cmapItemsTbody.innerHTML = "";
    items.forEach((item, idx) => {
      const tr = document.createElement("tr");

      // Col A: Changes
      const tdA = document.createElement("td");
      const inpA = document.createElement("input");
      inpA.className = "cmap-input";
      inpA.type = "text";
      inpA.placeholder = "—";
      inpA.value = item.changes || "";
      inpA.addEventListener("input", () => {
        item.changes = inpA.value;
      });
      tdA.appendChild(inpA);
      tr.appendChild(tdA);

      // Col B: Outline
      const tdB = document.createElement("td");
      const inpB = document.createElement("input");
      inpB.className = "cmap-input cmap-input--mono";
      inpB.type = "text";
      inpB.value = item.outline || `M1_L${idx + 1}`;
      inpB.addEventListener("input", () => {
        item.outline = inpB.value;
      });
      tdB.appendChild(inpB);
      tr.appendChild(tdB);

      // Col C: Item Name + source hint
      const tdC = document.createElement("td");
      const inpC = document.createElement("input");
      inpC.className = "cmap-input";
      inpC.type = "text";
      inpC.value = item.name || "";
      inpC.addEventListener("input", () => {
        item.name = inpC.value;
      });
      tdC.appendChild(inpC);
      if (item.source_file) {
        const hint = document.createElement("div");
        hint.className = "cmap-source-hint";
        hint.textContent = item.source_file;
        hint.title = item.source_file;
        tdC.appendChild(hint);
      }
      tr.appendChild(tdC);

      // Col D: Content status
      const tdD = document.createElement("td");
      const selD = document.createElement("select");
      selD.className = "cmap-select";
      const curVal = item.status !== undefined && item.status !== null ? String(item.status) : "";
      const optionsToRender = statusOpts.includes(curVal) ? statusOpts : [curVal, ...statusOpts];
      optionsToRender.forEach((optVal) => {
        const opt = document.createElement("option");
        opt.value = optVal;
        opt.textContent = optVal || "(Blank)";
        if (optVal === curVal) opt.selected = true;
        selD.appendChild(opt);
      });
      selD.addEventListener("change", () => {
        item.status = selD.value;
      });
      tdD.appendChild(selD);
      tr.appendChild(tdD);

      // Row actions
      const tdAct = document.createElement("td");
      const actWrap = document.createElement("div");
      actWrap.className = "cmap-row-actions";

      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "cmap-row-btn";
      upBtn.title = "Move row up";
      upBtn.textContent = "↑";
      upBtn.disabled = idx === 0;
      upBtn.addEventListener("click", () => {
        if (idx <= 0) return;
        const [moved] = items.splice(idx, 1);
        items.splice(idx - 1, 0, moved);
        renderCourseMapItemsTable();
      });

      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "cmap-row-btn";
      downBtn.title = "Move row down";
      downBtn.textContent = "↓";
      downBtn.disabled = idx === items.length - 1;
      downBtn.addEventListener("click", () => {
        if (idx >= items.length - 1) return;
        const [moved] = items.splice(idx, 1);
        items.splice(idx + 1, 0, moved);
        renderCourseMapItemsTable();
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "cmap-row-btn cmap-row-btn--danger";
      delBtn.title = "Remove row";
      delBtn.textContent = "×";
      delBtn.addEventListener("click", () => {
        items.splice(idx, 1);
        renderCourseMapItemsTable();
      });

      actWrap.appendChild(upBtn);
      actWrap.appendChild(downBtn);
      actWrap.appendChild(delBtn);
      tdAct.appendChild(actWrap);
      tr.appendChild(tdAct);

      els.cmapItemsTbody.appendChild(tr);
    });
  }

  function renderCourseMapEditor() {
    const draft = state.courseMap.draft;
    if (!draft) return;
    renderCourseMapMetadataGrid(els.cmapMetadataGrid, draft.metadata || [], {
      longKeys: ["course_description", "course_audience", "course_prerequisites"],
    });
    renderCourseMapMetadataGrid(els.cmapLinksGrid, draft.links || []);
    renderCourseMapObjectives(els.cmapObjectivesList, draft.objectives || [], {
      labelPrefix: "Course Objectives",
      showLen: true,
    });
    els.cmapModuleTitle.value = (draft.module && draft.module.title) || "";
    els.cmapModuleDesc.value = (draft.module && draft.module.description) || "";
    const modObjs = (draft.module && draft.module.objectives) || [];
    els.cmapModObjCount.textContent = String(modObjs.length);
    renderCourseMapObjectives(els.cmapModObjectivesList, modObjs, {
      labelPrefix: "Module objective #",
      showLen: false,
    });
    renderCourseMapItemsTable();
  }

  function buildCourseMapCsvText(draft) {
    const csvSpecialRe = /[",\r\n]/;
    const esc = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      return csvSpecialRe.test(s) ? `"${s.split('"').join('""')}"` : s;
    };
    const rows = [];
    (draft.metadata || []).forEach((m) => rows.push(["", m.label || "", m.value || "", ""]));
    (draft.objectives || []).forEach((o, i) => {
      const txt = o || "";
      rows.push(["", `Course Objectives ${i + 1}:`, txt, txt ? String(txt.length) : ""]);
    });
    rows.push(["", "", "", ""]);
    (draft.links || []).forEach((l) => rows.push(["", l.label || "", l.value || "", ""]));
    rows.push(["", "", "", ""]);
    const mod = draft.module || {};
    rows.push(["", mod.title || "Module 1", "", ""]);
    rows.push(["", "Module description:", mod.description || "", ""]);
    (mod.objectives || []).forEach((o, i) => rows.push(["", `Module objective #${i + 1}:`, o || "", ""]));
    rows.push([mod.changes_header || "Changes", "Outline", "Item Name", "Content status"]);
    (mod.items || []).forEach((it) => rows.push([it.changes || "", it.outline || "", it.name || "", it.status || ""]));
    return rows.map((r) => r.map(esc).join(",")).join("\n") + "\n";
  }

  async function loadCourseMapSheetTabs({ silent = false, targetSheetId = null, targetSheetTitle = "" } = {}) {
    const courseCode = state.courseMap.courseCode || state.currentCourseCode;
    const rawUrl = (els.cmapSheetUrl.value || "").trim();
    if (!courseCode || !rawUrl) {
      if (!silent) setCourseMapStatus("error", "Paste a Google Sheets URL first.");
      return;
    }
    state.courseMap.loadingTabs = true;
    els.cmapLoadTabsBtn.disabled = true;
    els.cmapLoadTabsBtn.textContent = "Loading…";
    if (!silent) setCourseMapStatus("info", "Checking Course Map tab in Google Sheets…");
    try {
      const reqBody = { spreadsheet_url: rawUrl };
      if (targetSheetId !== null && targetSheetId !== undefined && targetSheetId !== "") {
        reqBody.target_sheet_id = Number(targetSheetId);
      }
      if (targetSheetTitle) {
        reqBody.target_sheet_title = targetSheetTitle;
      }
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/course-map/sheets`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reqBody),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      state.courseMap.sheets = data.sheets || [];
      state.courseMap.workbookTitle = data.title || "";
      state.courseMap.config = data.config || state.courseMap.config;
      if (data.merged_draft) {
        state.courseMap.draft = data.merged_draft;
        renderCourseMapEditor();
      }
      if (data.config && data.config.spreadsheet_url) {
        els.cmapSheetUrl.value = data.config.spreadsheet_url;
      }
      updateCourseMapHeaderLink();
      const targetSh = data.target_sheet || {};
      renderCourseMapTargetSelect(
        targetSh.sheet_id !== undefined ? targetSh.sheet_id : (data.config ? data.config.target_sheet_id : null),
        targetSh.title || (data.config ? data.config.target_sheet_title : "")
      );

      const tabTitle = targetSh.title || "Course Map";
      const tabUrl = data.spreadsheet_url || (data.config ? data.config.spreadsheet_url : "");
      const pending = data.pending_changes || [];
      if (data.has_changes && pending.length > 0) {
        const names = pending.map((c) => c.label).slice(0, 4).join(", ");
        const extra = pending.length > 4 ? ` (+${pending.length - 4} more)` : "";
        setCourseMapStatus(
          "info",
          `${pending.length} field${pending.length === 1 ? "" : "s"} differ from "${tabTitle}": ${names}${extra}. Review below and click Update Course Map (A–D).`,
          tabUrl,
          `Open "${tabTitle}" ↗`
        );
      } else {
        setCourseMapStatus(
          "success",
          `"${tabTitle}" is in sync with your live HTML (columns A–D). Manual fields from the sheet are preserved below.`,
          tabUrl,
          `Open "${tabTitle}" ↗`
        );
      }
    } catch (err) {
      setCourseMapStatus("error", `Could not load sheet: ${err.message || err}`);
    } finally {
      state.courseMap.loadingTabs = false;
      els.cmapLoadTabsBtn.disabled = false;
      els.cmapLoadTabsBtn.textContent = "Load tabs";
    }
  }

  async function openCourseMapModal({ forceReset = false } = {}) {
    const course = getCourse(state.currentCourseCode);
    if (!course || course.entry_type === "learning_path") return;

    els.courseMapModal.classList.remove("hidden");
    els.cmapModalTitle.textContent = `Course map — ${course.title}`;
    setCourseMapFooterError("");
    setCourseMapStatus("", "");

    const needFetch = forceReset || !state.courseMap.draft || state.courseMap.courseCode !== course.code;
    if (needFetch) {
      state.courseMap.loading = true;
      els.cmapLoadingState.classList.remove("hidden");
      els.cmapEditorContent.classList.add("hidden");
      els.cmapPushBtn.disabled = true;
      try {
        const res = await fetch(`/api/courses/${encodeURIComponent(course.code)}/course-map`);
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `HTTP ${res.status}`);
        }
        state.courseMap.courseCode = course.code;
        state.courseMap.draft = data.draft;
        state.courseMap.config = data.config || {};
        state.courseMap.sheets = [];

        els.cmapSheetUrl.value = state.courseMap.config.spreadsheet_url || "";
        updateCourseMapHeaderLink();
        renderCourseMapTargetSelect(
          state.courseMap.config.target_sheet_id,
          state.courseMap.config.target_sheet_title
        );
        renderCourseMapEditor();
        els.cmapLoadingState.classList.add("hidden");
        els.cmapEditorContent.classList.remove("hidden");
        els.cmapPushBtn.disabled = false;

        if (els.cmapSheetUrl.value.trim()) {
          loadCourseMapSheetTabs({ silent: true });
        }
      } catch (err) {
        els.cmapLoadingState.classList.add("hidden");
        setCourseMapStatus("error", `Failed to build course map draft: ${err.message || err}`);
      } finally {
        state.courseMap.loading = false;
      }
    } else {
      renderCourseMapEditor();
      updateCourseMapHeaderLink();
    }
  }

  function closeCourseMapModal() {
    els.courseMapModal.classList.add("hidden");
    setCourseMapFooterError("");
  }

  async function pushCourseMapToSheets() {
    const courseCode = state.courseMap.courseCode || state.currentCourseCode;
    const draft = state.courseMap.draft;
    if (!courseCode || !draft || state.courseMap.pushing) return;

    const sheetUrl = (els.cmapSheetUrl.value || "").trim();
    const selOpt = els.cmapTargetSelect.options[els.cmapTargetSelect.selectedIndex];
    const targetId = selOpt && selOpt.value ? Number(selOpt.value) : null;
    const targetTitle = selOpt ? selOpt.textContent : "";

    setCourseMapFooterError("");
    if (!sheetUrl) {
      setCourseMapFooterError("Paste a Google Sheet URL before updating.");
      els.cmapSheetUrl.focus();
      return;
    }

    state.courseMap.pushing = true;
    els.cmapPushBtn.disabled = true;
    els.cmapPushBtn.textContent = "Updating columns A–D…";
    setCourseMapStatus("info", `Updating columns A–D in "${targetTitle || "Course Map"}"…`);

    try {
      const res = await fetch(`/api/courses/${encodeURIComponent(courseCode)}/course-map/push`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spreadsheet_url: sheetUrl,
          target_sheet_id: Number.isFinite(targetId) ? targetId : null,
          target_sheet_title: targetTitle,
          map_data: draft,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      const r = data.result || {};
      state.courseMap.config = data.config || state.courseMap.config;
      const tabTitle = r.sheet_title || targetTitle || "Course Map";
      if (r.updated) {
        const names = (r.changed_fields || []).map((c) => c.label);
        const summary = names.length ? ` (${names.slice(0, 4).join(", ")}${names.length > 4 ? "…" : ""})` : "";
        setCourseMapStatus(
          "success",
          `Updated "${tabTitle}" in place — ${names.length || r.cells_updated || 1} field${names.length === 1 ? "" : "s"} synced in columns A–D${summary}.`,
          r.sheet_url || "",
          `Open "${tabTitle}" ↗`
        );
        showToast(`Updated "${tabTitle}" in Google Sheets`);
      } else {
        setCourseMapStatus(
          "success",
          `"${tabTitle}" is already up to date — no changes needed in columns A–D.`,
          r.sheet_url || "",
          `Open "${tabTitle}" ↗`
        );
        showToast("Course map is already up to date");
      }
    } catch (err) {
      const msg = err.message || String(err);
      setCourseMapStatus("error", msg);
      setCourseMapFooterError(msg);
    } finally {
      state.courseMap.pushing = false;
      els.cmapPushBtn.disabled = false;
      els.cmapPushBtn.textContent = "Update Course Map (A–D)";
    }
  }

  // Course Map modal events
  els.courseMapBtn.addEventListener("click", () => openCourseMapModal({ forceReset: false }));
  els.cmapModalClose.addEventListener("click", closeCourseMapModal);
  els.cmapCancelBtn.addEventListener("click", closeCourseMapModal);
  els.courseMapModal.addEventListener("click", (e) => {
    if (e.target === els.courseMapModal) closeCourseMapModal();
  });
  els.cmapSheetUrl.addEventListener("input", updateCourseMapHeaderLink);
  els.cmapLoadTabsBtn.addEventListener("click", () => loadCourseMapSheetTabs({ silent: false }));
  els.cmapTargetSelect.addEventListener("change", () => {
    const selOpt = els.cmapTargetSelect.options[els.cmapTargetSelect.selectedIndex];
    if (!selOpt || !selOpt.value) return;
    loadCourseMapSheetTabs({
      silent: false,
      targetSheetId: Number(selOpt.value),
      targetSheetTitle: selOpt.textContent || "",
    });
  });
  els.cmapModuleTitle.addEventListener("input", () => {
    if (state.courseMap.draft && state.courseMap.draft.module) {
      state.courseMap.draft.module.title = els.cmapModuleTitle.value;
    }
  });
  els.cmapModuleDesc.addEventListener("input", () => {
    if (state.courseMap.draft && state.courseMap.draft.module) {
      state.courseMap.draft.module.description = els.cmapModuleDesc.value;
    }
  });
  els.cmapAddObjectiveBtn.addEventListener("click", () => {
    if (!state.courseMap.draft) return;
    state.courseMap.draft.objectives = state.courseMap.draft.objectives || [];
    state.courseMap.draft.objectives.push("");
    renderCourseMapObjectives(els.cmapObjectivesList, state.courseMap.draft.objectives, {
      labelPrefix: "Course Objectives",
      showLen: true,
    });
  });
  els.cmapAddModObjBtn.addEventListener("click", () => {
    if (!state.courseMap.draft || !state.courseMap.draft.module) return;
    state.courseMap.draft.module.objectives = state.courseMap.draft.module.objectives || [];
    state.courseMap.draft.module.objectives.push("");
    els.cmapModObjCount.textContent = String(state.courseMap.draft.module.objectives.length);
    renderCourseMapObjectives(els.cmapModObjectivesList, state.courseMap.draft.module.objectives, {
      labelPrefix: "Module objective #",
      showLen: false,
    });
  });
  els.cmapSyncModBtn.addEventListener("click", () => {
    const draft = state.courseMap.draft;
    if (!draft || !draft.module) return;
    const descEntry = (draft.metadata || []).find((m) => m.key === "course_description");
    if (descEntry) {
      draft.module.description = descEntry.value || "";
      els.cmapModuleDesc.value = draft.module.description;
    }
    draft.module.objectives = [...(draft.objectives || [])];
    els.cmapModObjCount.textContent = String(draft.module.objectives.length);
    renderCourseMapObjectives(els.cmapModObjectivesList, draft.module.objectives, {
      labelPrefix: "Module objective #",
      showLen: false,
    });
    showToast("Synced module description and objectives from course details");
  });
  els.cmapRenumberBtn.addEventListener("click", () => {
    const draft = state.courseMap.draft;
    if (!draft || !draft.module) return;
    (draft.module.items || []).forEach((it, idx) => {
      it.outline = `M1_L${idx + 1}`;
    });
    renderCourseMapItemsTable();
    showToast("Renumbered outline codes (M1_L1…)");
  });
  els.cmapAddItemBtn.addEventListener("click", () => {
    const draft = state.courseMap.draft;
    if (!draft || !draft.module) return;
    const items = draft.module.items || [];
    items.push({
      changes: "",
      outline: `M1_L${items.length + 1}`,
      name: "",
      status: "Net new content",
      source_file: "",
    });
    renderCourseMapItemsTable();
  });
  els.cmapResetBtn.addEventListener("click", () => {
    openCourseMapModal({ forceReset: true });
    showToast("Reset course map draft from course files");
  });
  els.cmapCsvBtn.addEventListener("click", () => {
    const draft = state.courseMap.draft;
    if (!draft) return;
    const csvText = buildCourseMapCsvText(draft);
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${draft.course_code || "course"}_course_map_A-D.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("Downloaded columns A–D CSV");
  });
  els.cmapPushBtn.addEventListener("click", pushCourseMapToSheets);

  // Draggable split divider (smooth pointer drag + double-click reset + keyboard resize)
  els.splitDivider.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    els.splitWorkspace.classList.add("is-resizing");
    els.splitDivider.setPointerCapture(e.pointerId);

    const onMove = (ev) => {
      const rect = els.splitWorkspace.getBoundingClientRect();
      if (rect.width <= 0) return;
      const pct = ((ev.clientX - rect.left) / rect.width) * 100;
      applySplitRatio(pct, { persist: false });
    };

    const onUp = (ev) => {
      els.splitWorkspace.classList.remove("is-resizing");
      try {
        els.splitDivider.releasePointerCapture(ev.pointerId);
      } catch (_) {}
      applySplitRatio(state.splitRatio, { persist: true });
      if (state.splitOpen && state.currentCourseCode && getEffectiveSplitLeftMode(getCourse(state.currentCourseCode)) === "github") {
        setTimeout(() => recomputeGitScrollAnchors(), 120);
      }
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  });

  els.splitDivider.addEventListener("dblclick", () => {
    applySplitRatio(50, { persist: true });
    if (state.splitOpen && state.currentCourseCode && getEffectiveSplitLeftMode(getCourse(state.currentCourseCode)) === "github") {
      setTimeout(() => recomputeGitScrollAnchors(), 120);
    }
    showToast("Reset split to 50 / 50");
  });

  els.splitDivider.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      applySplitRatio(state.splitRatio - 5, { persist: true });
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      applySplitRatio(state.splitRatio + 5, { persist: true });
    } else if (e.key === "Home") {
      e.preventDefault();
      applySplitRatio(50, { persist: true });
    }
  });

  els.viewerStarBtn.addEventListener("click", () => {
    if (state.currentCourseCode) {
      toggleStar(state.currentCourseCode);
    }
  });

  els.prevPageBtn.addEventListener("click", () => {
    const course = getCourse(state.currentCourseCode);
    if (!course) return;
    const idx = course.pages.findIndex((p) => p.filename === state.currentFilename);
    if (idx > 0) {
      selectPage(course.code, course.pages[idx - 1].filename, { pushHash: true });
    }
  });

  els.nextPageBtn.addEventListener("click", () => {
    const course = getCourse(state.currentCourseCode);
    if (!course) return;
    const idx = course.pages.findIndex((p) => p.filename === state.currentFilename);
    if (idx >= 0 && idx < course.pages.length - 1) {
      selectPage(course.code, course.pages[idx + 1].filename, { pushHash: true });
    }
  });

  els.notifBellBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const opening = !state.notifOpen;
    setNotifPopoverOpen(opening);
    if (opening) {
      renderNotificationBell();
    }
  });
  els.notifPopoverClose.addEventListener("click", () => {
    setNotifPopoverOpen(false);
  });
  document.addEventListener("click", (e) => {
    if (state.notifOpen && !els.notifPopover.contains(e.target) && !els.notifBellBtn.contains(e.target)) {
      setNotifPopoverOpen(false);
    }
  });
  els.notifGdocsCheckBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    checkGdocsForCurrentPage({ manual: true, force: true });
  });
  els.notifGdocsSyncBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const target = getLinkedGdocsTarget();
    const chk =
      target &&
      state.gdocsCheck &&
      state.gdocsCheck.courseCode === target.course.code &&
      state.gdocsCheck.mdFile === target.mdFile
        ? state.gdocsCheck.result
        : null;
    if (target && chk && !chk.ok && chk.push_failed) {
      retryFailedGdocsPush({
        courseCode: target.course.code,
        mdFile: target.mdFile,
        htmlFile: target.htmlFile,
        docUrl: chk.doc_url || "",
        tabLabel: chk.tab_label || "",
      });
    } else {
      syncGdocsFromNotifications();
    }
  });
  if (els.notifGdocsCancelBtn) {
    els.notifGdocsCancelBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      cancelActiveGdocsOp({ userInitiated: true });
    });
  }
  if (els.notifDriveConfigBtn) {
    els.notifDriveConfigBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      if (state.currentCourseCode) openDriveFolderModal(state.currentCourseCode);
    });
  }
  if (els.driveFolderMenuBtn) {
    els.driveFolderMenuBtn.addEventListener("click", () => {
      closeAllTopbarMenus();
      if (state.currentCourseCode) openDriveFolderModal(state.currentCourseCode);
    });
  }
  if (els.dfModalClose) {
    els.dfModalClose.addEventListener("click", closeDriveFolderModal);
  }
  if (els.dfDoneBtn) {
    els.dfDoneBtn.addEventListener("click", closeDriveFolderModal);
  }
  if (els.driveFolderModal) {
    els.driveFolderModal.addEventListener("click", (e) => {
      if (e.target === els.driveFolderModal) closeDriveFolderModal();
    });
  }
  if (els.dfSaveBtn) {
    els.dfSaveBtn.addEventListener("click", () => saveDriveFolderUrl({ remove: false }));
  }
  if (els.dfRemoveBtn) {
    els.dfRemoveBtn.addEventListener("click", () => saveDriveFolderUrl({ remove: true }));
  }
  if (els.dfUrlInput) {
    els.dfUrlInput.addEventListener("input", () => {
      if (els.dfScanBtn && !state.driveFolder.scanning) {
        els.dfScanBtn.disabled = !els.dfUrlInput.value.trim();
      }
    });
    els.dfUrlInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        saveDriveFolderUrl({ remove: false });
      }
    });
  }
  if (els.dfTrackSelect) {
    els.dfTrackSelect.addEventListener("change", () => {
      if (els.dfCustomTrackInput) {
        const isCustom = els.dfTrackSelect.value === "__custom__";
        els.dfCustomTrackInput.classList.toggle("hidden", !isCustom);
        if (isCustom) els.dfCustomTrackInput.focus();
      }
    });
  }
  if (els.dfCreateLocalBtn) {
    els.dfCreateLocalBtn.addEventListener("click", createLocalCourseFolderFromModal);
  }
  if (els.dfScanBtn) {
    els.dfScanBtn.addEventListener("click", scanDriveFolderInModal);
  }
  if (els.mdGdocsPrevBtn) {
    els.mdGdocsPrevBtn.addEventListener("click", () => {
      if (state.gdocsReview) focusGdocsReviewChange(state.gdocsReview.activeIdx - 1);
    });
  }
  if (els.mdGdocsNextBtn) {
    els.mdGdocsNextBtn.addEventListener("click", () => {
      if (state.gdocsReview) focusGdocsReviewChange(state.gdocsReview.activeIdx + 1);
    });
  }
  if (els.mdGdocsApplyBtn) {
    els.mdGdocsApplyBtn.addEventListener("click", applyGdocsVisualReview);
  }
  if (els.mdGdocsCodeDiffBtn) {
    els.mdGdocsCodeDiffBtn.addEventListener("click", openCodeDiffFromGdocsReview);
  }
  if (els.mdGdocsExitBtn) {
    els.mdGdocsExitBtn.addEventListener("click", () => exitGdocsVisualReview({ rerenderMarkdown: true }));
  }
  els.notifBpScanBtn.addEventListener("click", () => {
    runBlueprintScan({ fromBell: true });
  });
  els.notifBpOpenBtn.addEventListener("click", () => {
    openBlueprintPage(state.currentCourseCode, { pushHash: true });
  });

  els.bpBackBtn.addEventListener("click", backToCourseFromBlueprint);
  els.bpLoadTabsBtn.addEventListener("click", loadBlueprintTabs);
  els.bpScanBtn.addEventListener("click", () => runBlueprintScan({ fromBell: false }));
  [
    [els.bpFilterPending, "pending"],
    [els.bpFilterAccepted, "accepted"],
    [els.bpFilterRejected, "rejected"],
    [els.bpFilterAll, "all"],
  ].forEach(([btn, key]) => {
    btn.addEventListener("click", () => {
      state.blueprint.statusFilter = key;
      renderBlueprintPage();
    });
  });
  [
    [els.bpModeAll, "all"],
    [els.bpModeDiff, "diff"],
    [els.bpModeQueue, "queue"],
  ].forEach(([btn, key]) => {
    btn.addEventListener("click", () => {
      state.blueprint.modeFilter = key;
      renderBlueprintPage();
    });
  });

  async function refreshHomeStateOnFocus() {
    refreshWorkTrackerOnFocus();
    const now = Date.now();
    if (now - state.lastHomeFocusRefreshAt < 10000) return;
    state.lastHomeFocusRefreshAt = now;
    try {
      await Promise.all([fetchDesks(), fetchCourses({ silent: true }), fetchHomePeerReviews()]);
      if (!state.currentCourseCode) renderHome();
    } catch (_) {}
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (!state.gdocsReview && !state.gdocsSyncing && !state.mdSyncing) {
        fetchGlobalGdocsNotifications({ auto: true });
      }
      fetchComponentLibraryUpdates({ auto: true });
      if (state.currentCourseCode && state.currentFilename) {
        syncPageMtime(state.currentCourseCode, state.currentFilename, {
          reloadIfChanged: true,
          showNotice: true,
        });
      }
      if (
        state.currentCourseCode &&
        !state.diffContext &&
        !state.conflictContext &&
        !state.gdocsReview &&
        !state.gdocsSyncing &&
        !state.mdSyncing
      ) {
        checkGdocsForCurrentPage({ manual: false, force: false });
      } else if (!state.currentCourseCode) {
        refreshHomeStateOnFocus();
      }
    }
  });
  window.addEventListener("focus", () => {
    if (!state.gdocsReview && !state.gdocsSyncing && !state.mdSyncing) {
      fetchGlobalGdocsNotifications({ auto: true });
    }
    fetchComponentLibraryUpdates({ auto: true });
    if (state.currentCourseCode && state.currentFilename) {
      syncPageMtime(state.currentCourseCode, state.currentFilename, {
        reloadIfChanged: true,
        showNotice: true,
      });
    }
    if (
      state.currentCourseCode &&
      !state.diffContext &&
      !state.conflictContext &&
      !state.gdocsReview &&
      !state.gdocsSyncing &&
      !state.mdSyncing
    ) {
      checkGdocsForCurrentPage({ manual: false, force: false });
    } else if (!state.currentCourseCode) {
      refreshHomeStateOnFocus();
    }
  });

  els.reloadPageBtn.addEventListener("click", async () => {
    if (!state.currentCourseCode || !state.currentFilename) return;
    if (!confirmDiscardUnsaved({ checkHtml: true, checkInline: true, checkSwap: true, actionLabel: "reload from disk" })) {
      return;
    }
    state.markdownData = null;
    state.htmlData = null;
    state.htmlDraft = "";
    state.gdocsCheck = null;
    cancelActiveGdocsOp({ userInitiated: false });
    state.gdocsChecking = false;
    state.gdocsSyncing = false;
    state.viewerSyncError = null;
    renderViewerSyncErrorBanner();
    exitGdocsVisualReview({ rerenderMarkdown: false });
    setNotifPopoverOpen(false);
    closeAllTopbarMenus();
    leaveBlueprintPage();
    renderNotificationBell();
    state.inlineEdits.clear();
    if (state.swapSession) {
      clearSwapSession({ restoreDom: false });
    }
    updateQuickEditUi();
    updateHtmlDirtyUi();
    await fetchCourses({ silent: true });
    selectPage(state.currentCourseCode, state.currentFilename, { pushHash: false, forceReload: true });
    showToast(state.splitOpen ? "Markdown and HTML reloaded" : "Page reloaded");
  });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (state.homeNotif.open) {
        e.preventDefault();
        setHomeNotifPopoverOpen(false);
        return;
      }
      if (state.autostart.open) {
        e.preventDefault();
        setAutostartPopoverOpen(false);
        return;
      }
      if (state.notifOpen) {
        e.preventDefault();
        setNotifPopoverOpen(false);
        return;
      }
      if (state.openTopbarMenu) {
        e.preventDefault();
        closeAllTopbarMenus();
        return;
      }
      if (els.driveFolderModal && !els.driveFolderModal.classList.contains("hidden")) {
        e.preventDefault();
        closeDriveFolderModal();
        return;
      }
      if (els.gdocsCompareModal && !els.gdocsCompareModal.classList.contains("hidden")) {
        e.preventDefault();
        closeGdocsCompareModal();
        return;
      }
      if (els.docPreviewModal && !els.docPreviewModal.classList.contains("hidden")) {
        e.preventDefault();
        closeDocPreviewModal();
        return;
      }
      if (els.githubPublishModal && !els.githubPublishModal.classList.contains("hidden")) {
        e.preventDefault();
        closeGithubPublishPanel();
        return;
      }
      if (els.taskDrawerBackdrop && !els.taskDrawerBackdrop.classList.contains("hidden")) {
        e.preventDefault();
        closeTaskDrawer();
        return;
      }
      if (els.jobModal && !els.jobModal.classList.contains("hidden")) {
        e.preventDefault();
        closeJobModal();
        return;
      }
      if (!els.courseMapModal.classList.contains("hidden")) {
        e.preventDefault();
        closeCourseMapModal();
        return;
      }
      if (!els.catalogModal.classList.contains("hidden")) {
        e.preventDefault();
        closeCatalogPreviewModal();
        return;
      }
      if (!els.diffModal.classList.contains("hidden")) {
        e.preventDefault();
        closeDiffModal();
        return;
      }
      if (!els.conflictModal.classList.contains("hidden")) {
        e.preventDefault();
        closeConflictModal();
        return;
      }
      if (state.swapPickMode) {
        e.preventDefault();
        setSwapPickMode(false, { announce: false });
        return;
      }
      if (state.reviewPickMode) {
        e.preventDefault();
        setReviewPickMode(false, { announce: false });
        return;
      }
    }
    if (!state.currentCourseCode || !e.altKey) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      els.prevPageBtn.click();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      els.nextPageBtn.click();
    }
  });

  window.addEventListener("beforeunload", (e) => {
    if (hasUnsavedHtml() || hasUnsavedInline() || hasActiveSwapPreview()) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  window.addEventListener("hashchange", applyRouteFromHash);
  if (els.menuEditBtn) {
    els.menuEditBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleTopbarMenu("edit");
    });
  }
  if (els.menuReviewBtn) {
    els.menuReviewBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleTopbarMenu("review");
    });
  }
  if (els.menuPublishBtn) {
    els.menuPublishBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleTopbarMenu("publish");
    });
  }
  if (els.menuBlueprintBtn) {
    els.menuBlueprintBtn.addEventListener("click", () => {
      closeAllTopbarMenus();
      if (state.currentCourseCode) {
        openBlueprintPage(state.currentCourseCode);
      }
    });
  }
  if (els.menuPublishPushBtn) {
    els.menuPublishPushBtn.addEventListener("click", () => {
      closeAllTopbarMenus();
      if (state.currentCourseCode) {
        openGithubPublishPanel(state.currentCourseCode);
      }
    });
  }
  [els.menuEditPopover, els.menuReviewPopover, els.menuPublishPopover].forEach((pop) => {
    if (!pop) return;
    pop.addEventListener("click", (e) => {
      const item = e.target.closest(".topbar-menu-item");
      if (item && !item.disabled) {
        closeAllTopbarMenus();
      }
    });
  });
  function renderAutostartUi() {
    if (!els.autostartBtn) return;
    const as = state.autostart;
    const data = as.data;
    const bk = state.backup.data;

    if (els.autostartBtnDot) {
      els.autostartBtnDot.classList.remove("autostart-dot--ok", "autostart-dot--warn", "autostart-dot--muted");
      const bkWarn = Boolean(bk && (bk.overall_state === "warn" || bk.repo_missing));
      if (!data && !bk) {
        els.autostartBtnDot.classList.add("autostart-dot--muted");
      } else if (bkWarn || (data && data.overall_state === "partial")) {
        els.autostartBtnDot.classList.add("autostart-dot--warn");
      } else if (data && data.overall_state === "on") {
        els.autostartBtnDot.classList.add("autostart-dot--ok");
      } else {
        els.autostartBtnDot.classList.add("autostart-dot--muted");
      }
    }

    if (els.autostartBtnLabel) {
      if (!data) {
        els.autostartBtnLabel.textContent = "Status";
      } else if (bk && bk.repo_missing) {
        els.autostartBtnLabel.textContent = "Backup setup";
      } else if (data.overall_state === "on") {
        els.autostartBtnLabel.textContent = "Auto-start on";
      } else if (data.overall_state === "partial") {
        els.autostartBtnLabel.textContent = `Auto-start (${data.enabled_count}/${data.total_count})`;
      } else {
        els.autostartBtnLabel.textContent = "Auto-start off";
      }
    }

    if (els.autostartBtn && (data || bk)) {
      const parts = [];
      if (data && data.summary) parts.push(data.summary);
      if (bk && bk.summary) parts.push(`GitHub backup: ${bk.summary}`);
      els.autostartBtn.title = parts.join(" · ") || "Manage login auto-start and GitHub backup";
    }

    if (els.autostartUrlCode && data && data.standalone_url) {
      els.autostartUrlCode.textContent = data.standalone_url;
    }

    if (els.autostartSwitch) {
      const checked = Boolean(data && data.all_enabled);
      els.autostartSwitch.setAttribute("aria-checked", String(checked));
      const canModify = !data || data.can_modify !== false;
      els.autostartSwitch.disabled = as.loading || as.saving || !canModify;
    }

    if (els.autostartNotice) {
      els.autostartNotice.classList.remove("is-error");
      if (as.error) {
        els.autostartNotice.textContent = as.error;
        els.autostartNotice.classList.add("is-error");
        els.autostartNotice.classList.remove("hidden");
      } else if (data && data.can_modify === false) {
        els.autostartNotice.textContent = "";
        const prefix = document.createTextNode("Running inside Jetski sidecar sandbox. Open ");
        const link = document.createElement("a");
        link.href = data.standalone_url || "http://127.0.0.1:8780/";
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = data.standalone_url || "http://127.0.0.1:8780/";
        const suffix = document.createTextNode(" to change system startup settings.");
        els.autostartNotice.append(prefix, link, suffix);
        els.autostartNotice.classList.remove("hidden");
      } else {
        els.autostartNotice.textContent = "";
        els.autostartNotice.classList.add("hidden");
      }
    }

    if (els.autostartServerDot && els.autostartServerText) {
      els.autostartServerDot.classList.remove("autostart-dot--ok", "autostart-dot--warn", "autostart-dot--muted");
      if (as.loading && !data) {
        els.autostartServerDot.classList.add("autostart-dot--muted");
        els.autostartServerText.textContent = "Checking server status…";
      } else if (data && data.server_running) {
        els.autostartServerDot.classList.add("autostart-dot--ok");
        const pidSuffix = data.main_pid ? ` (PID ${data.main_pid})` : "";
        els.autostartServerText.textContent = `Server running at ${data.standalone_url || "http://127.0.0.1:8780/"}${pidSuffix}`;
      } else {
        els.autostartServerDot.classList.add("autostart-dot--warn");
        els.autostartServerText.textContent = "Standalone server is not responding";
      }
    }

    if (els.autostartVerifyBtn) {
      els.autostartVerifyBtn.disabled = as.verifying || as.saving;
      els.autostartVerifyBtn.textContent = as.verifying ? "Checking…" : "Verify now";
    }

    if (els.autostartLayersCount) {
      if (!data) {
        els.autostartLayersCount.textContent = as.loading ? "Checking…" : "Unavailable";
      } else {
        els.autostartLayersCount.textContent = `${data.enabled_count} of ${data.total_count} active`;
      }
    }

    if (els.autostartLayersList) {
      els.autostartLayersList.textContent = "";
      const layers = (data && Array.isArray(data.layers)) ? data.layers : [];
      if (!layers.length) {
        const li = document.createElement("li");
        li.className = "autostart-layer-item";
        const detail = document.createElement("span");
        detail.className = "autostart-layer-detail";
        detail.textContent = as.loading ? "Checking startup layers…" : "No startup layer details available.";
        li.appendChild(detail);
        els.autostartLayersList.appendChild(li);
      } else {
        for (const layer of layers) {
          const li = document.createElement("li");
          li.className = "autostart-layer-item";

          const info = document.createElement("div");
          info.className = "autostart-layer-info";
          const nameEl = document.createElement("span");
          nameEl.className = "autostart-layer-name";
          nameEl.textContent = layer.label || layer.id || "Layer";
          const detailEl = document.createElement("span");
          detailEl.className = "autostart-layer-detail";
          detailEl.textContent = layer.detail || layer.description || "";
          info.append(nameEl, detailEl);

          const stateEl = document.createElement("span");
          stateEl.className = `autostart-layer-state${layer.enabled ? " is-active" : ""}`;
          const dotEl = document.createElement("span");
          dotEl.className = `autostart-dot ${layer.enabled ? "autostart-dot--ok" : "autostart-dot--muted"}`;
          dotEl.setAttribute("aria-hidden", "true");
          const labelEl = document.createElement("span");
          labelEl.textContent = layer.status_text || (layer.enabled ? "Active" : "Off");
          stateEl.append(dotEl, labelEl);

          li.append(info, stateEl);
          els.autostartLayersList.appendChild(li);
        }
      }
    }
    renderHomeNotificationBell();
  }

  function formatBackupTimestamp(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  }

  function renderBackupUi() {
    const bkState = state.backup;
    const data = bkState.data;

    if (els.backupRepoLink && data) {
      els.backupRepoLink.textContent = data.remote_slug || "jafitzgerald-oss/cls-id-hub";
      els.backupRepoLink.href = data.repo_missing
        ? (data.create_repo_url || "https://github.com/new?name=cls-id-hub&visibility=private")
        : (data.remote_web_url || "https://github.com/jafitzgerald-oss/cls-id-hub");
    }

    if (els.backupStatusDot && els.backupStatusText && els.backupMetaText) {
      els.backupStatusDot.classList.remove("autostart-dot--ok", "autostart-dot--warn", "autostart-dot--muted");
      if (bkState.loading && !data) {
        els.backupStatusDot.classList.add("autostart-dot--muted");
        els.backupStatusText.textContent = "Checking backup status…";
        els.backupMetaText.textContent = "";
      } else if (!data) {
        els.backupStatusDot.classList.add("autostart-dot--muted");
        els.backupStatusText.textContent = "Backup status unavailable";
        els.backupMetaText.textContent = "";
      } else {
        if (data.overall_state === "ok") {
          els.backupStatusDot.classList.add("autostart-dot--ok");
        } else if (data.overall_state === "warn") {
          els.backupStatusDot.classList.add("autostart-dot--warn");
        } else {
          els.backupStatusDot.classList.add("autostart-dot--muted");
        }
        els.backupStatusText.textContent = data.summary || "Backup status";
        const metaParts = [];
        if (data.last_commit_sha) {
          const ts = formatBackupTimestamp(data.last_commit_at);
          metaParts.push(ts ? `Last commit ${data.last_commit_sha} · ${ts}` : `Last commit ${data.last_commit_sha}`);
        }
        if (data.pending_files > 0) {
          metaParts.push(`${data.pending_files} changed file${data.pending_files === 1 ? "" : "s"}`);
        }
        if (data.unpushed_commits > 0) {
          metaParts.push(`${data.unpushed_commits} unpushed`);
        }
        els.backupMetaText.textContent = metaParts.join(" · ") || "Includes code, Jetski plugin, and tracker data";
      }
    }

    if (els.backupNowBtn) {
      const canModify = !data || data.can_modify !== false;
      els.backupNowBtn.disabled = bkState.running || bkState.togglingTimer || !canModify;
      els.backupNowBtn.textContent = bkState.running ? "Backing up…" : "Back up now";
    }

    if (els.backupNotice) {
      els.backupNotice.classList.remove("is-error");
      if (data && data.repo_missing) {
        els.backupNotice.textContent = "";
        const pre = document.createTextNode("Local snapshot saved. ");
        const a = document.createElement("a");
        a.href = data.create_repo_url || "https://github.com/new?name=cls-id-hub&visibility=private";
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = `Create private repo ${data.remote_slug || "jafitzgerald-oss/cls-id-hub"} on GitHub`;
        const post = document.createTextNode(", then click Back up now.");
        els.backupNotice.append(pre, a, post);
        els.backupNotice.classList.remove("hidden");
      } else if (bkState.error || (data && data.last_error)) {
        els.backupNotice.textContent = bkState.error || data.last_error;
        els.backupNotice.classList.add("is-error");
        els.backupNotice.classList.remove("hidden");
      } else {
        els.backupNotice.textContent = "";
        els.backupNotice.classList.add("hidden");
      }
    }

    if (els.backupTimerSwitch) {
      const enabled = Boolean(data && data.timer_enabled);
      els.backupTimerSwitch.setAttribute("aria-checked", String(enabled));
      const canModify = !data || data.can_modify !== false;
      els.backupTimerSwitch.disabled = bkState.loading || bkState.togglingTimer || !canModify;
    }

    if (els.backupTimerDetail) {
      const timer = data && data.timer;
      if (!timer) {
        els.backupTimerDetail.textContent = bkState.loading ? "Checking schedule…" : "Unavailable";
      } else if (timer.enabled && timer.active) {
        els.backupTimerDetail.textContent = timer.detail || timer.schedule || "Runs daily at 18:00";
      } else {
        els.backupTimerDetail.textContent = "Off — manual backups only";
      }
    }

    renderAutostartUi();
  }

  async function fetchBackupStatus({ silent = false } = {}) {
    if (!els.backupNowBtn) return;
    state.backup.loading = true;
    state.backup.error = "";
    renderBackupUi();
    try {
      const res = await fetch("/api/backup", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      state.backup.data = data;
    } catch (err) {
      state.backup.error = `Could not check GitHub backup status (${err.message})`;
      if (!silent) showToast(state.backup.error);
    } finally {
      state.backup.loading = false;
      renderBackupUi();
    }
  }

  async function runGithubBackupNow() {
    if (state.backup.running) return;
    state.backup.running = true;
    state.backup.error = "";
    renderBackupUi();
    try {
      const res = await fetch("/api/backup/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await res.json();
      if (data && typeof data === "object" && "remote_slug" in data) {
        state.backup.data = data;
      } else if (data && data.status) {
        state.backup.data = data.status;
      }
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || data.message || `HTTP ${res.status}`);
      }
      showToast(data.message || "Backed up CLS ID Hub to GitHub");
    } catch (err) {
      state.backup.error = err.message || "Backup push failed";
      showToast(state.backup.error);
    } finally {
      state.backup.running = false;
      renderBackupUi();
    }
  }

  async function toggleDailyBackupTimer() {
    if (state.backup.togglingTimer) return;
    const nextEnabled = !(state.backup.data && state.backup.data.timer_enabled);
    state.backup.togglingTimer = true;
    state.backup.error = "";
    renderBackupUi();
    try {
      const res = await fetch("/api/backup/timer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = await res.json();
      if (data && typeof data === "object" && "remote_slug" in data) {
        state.backup.data = data;
      } else if (data && data.status) {
        state.backup.data = data.status;
      }
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || data.message || `HTTP ${res.status}`);
      }
      showToast(data.message || (nextEnabled ? "Daily GitHub backup enabled" : "Daily GitHub backup turned off"));
    } catch (err) {
      state.backup.error = err.message || "Could not update daily backup timer";
      showToast(state.backup.error);
    } finally {
      state.backup.togglingTimer = false;
      renderBackupUi();
    }
  }

  function setAutostartPopoverOpen(open) {
    if (!els.autostartPopover || !els.autostartBtn) return;
    state.autostart.open = Boolean(open);
    if (state.autostart.open) {
      setHomeNotifPopoverOpen(false);
    }
    els.autostartPopover.classList.toggle("hidden", !state.autostart.open);
    els.autostartBtn.setAttribute("aria-expanded", String(state.autostart.open));
    if (state.autostart.open) {
      fetchAutostartStatus({ silent: true });
      fetchBackupStatus({ silent: true });
    }
  }

  function setHomeNotifPopoverOpen(open) {
    if (!els.homeNotifPopover || !els.homeNotifBellBtn) return;
    state.homeNotif.open = Boolean(open);
    if (state.homeNotif.open) {
      setAutostartPopoverOpen(false);
    }
    els.homeNotifPopover.classList.toggle("hidden", !state.homeNotif.open);
    els.homeNotifBellBtn.classList.toggle("is-open", state.homeNotif.open);
    els.homeNotifBellBtn.setAttribute("aria-expanded", String(state.homeNotif.open));
    if (state.homeNotif.open) {
      renderHomeNotificationBell();
    }
  }

  function renderHomeNotificationBell() {
    if (!els.homeNotifBellBtn) return;
    const hn = state.homeNotif;

    // 1. Aggregate live course signals (Review Queue, Blueprint gaps, uncommitted local edits)
    const courseByCode = new Map();
    (state.courses || []).forEach((c) => {
      if (c && c.code) courseByCode.set(c.code, c);
    });

    const jobSignalsByCourse = new Map();
    const jobs = (state.workTracker && Array.isArray(state.workTracker.jobs)) ? state.workTracker.jobs : [];
    jobs.forEach((job) => {
      if (!job || job.status === "closed" || !job.course_code || !job.live_signals) return;
      const code = job.course_code;
      const prev = jobSignalsByCourse.get(code) || { reviewOpen: 0, bpPending: 0, title: job.title || code };
      prev.reviewOpen = Math.max(prev.reviewOpen, Number(job.live_signals.review_open || 0));
      prev.bpPending = Math.max(prev.bpPending, Number(job.live_signals.blueprint_pending || 0));
      jobSignalsByCourse.set(code, prev);
    });

    const candidateCodes = new Set();
    (state.courses || []).forEach((c) => {
      if (c && c.code && (c.active || Number(c.modified_count || 0) > 0)) {
        candidateCodes.add(c.code);
      }
    });
    jobSignalsByCourse.forEach((sig, code) => {
      if (sig.reviewOpen > 0 || sig.bpPending > 0) {
        candidateCodes.add(code);
      }
    });

    const courseItems = [];
    candidateCodes.forEach((code) => {
      const course = courseByCode.get(code) || null;
      const sig = jobSignalsByCourse.get(code) || { reviewOpen: 0, bpPending: 0, title: code };
      const modifiedCount = course ? Number(course.modified_count || 0) : 0;
      const reviewOpen = Number(sig.reviewOpen || 0);
      const bpPending = Number(sig.bpPending || 0);
      if (reviewOpen === 0 && bpPending === 0 && modifiedCount === 0) return;
      courseItems.push({
        courseCode: code,
        title: (course && course.title) || sig.title || code,
        defaultPage: (course && course.default_page) || "",
        reviewOpen,
        bpPending,
        modifiedCount,
        hasCourse: Boolean(course),
      });
    });
    courseItems.sort((a, b) => {
      const aUrg = (a.reviewOpen + a.bpPending > 0 ? 1 : 0);
      const bUrg = (b.reviewOpen + b.bpPending > 0 ? 1 : 0);
      if (aUrg !== bUrg) return bUrg - aUrg;
      if (a.modifiedCount !== b.modifiedCount) return b.modifiedCount - a.modifiedCount;
      return a.title.localeCompare(b.title);
    });

    const reviewOpenTotal = courseItems.reduce((sum, item) => sum + item.reviewOpen, 0);
    const bpPendingTotal = courseItems.reduce((sum, item) => sum + item.bpPending, 0);
    const uncommittedCoursesCount = courseItems.filter((item) => item.modifiedCount > 0).length;
    const courseBadgeCount = reviewOpenTotal + bpPendingTotal + uncommittedCoursesCount;

    if (els.homeNotifCoursesCard && els.homeNotifCoursesDot && els.homeNotifCoursesText && els.homeNotifCoursesList) {
      els.homeNotifCoursesCard.classList.toggle("is-info-alert", reviewOpenTotal > 0 || bpPendingTotal > 0);
      els.homeNotifCoursesCard.classList.toggle("is-alert", reviewOpenTotal === 0 && bpPendingTotal === 0 && uncommittedCoursesCount > 0);
      els.homeNotifCoursesDot.className = "notif-status-dot " + (
        (reviewOpenTotal > 0 || bpPendingTotal > 0)
          ? "notif-status-dot--blue"
          : uncommittedCoursesCount > 0
            ? "notif-status-dot--amber"
            : "notif-status-dot--ok"
      );
      if (els.homeNotifCoursesPill) {
        els.homeNotifCoursesPill.classList.toggle("hidden", courseBadgeCount === 0);
        els.homeNotifCoursesPill.textContent = `${courseBadgeCount} open`;
      }

      els.homeNotifCoursesList.innerHTML = "";
      if (courseItems.length === 0) {
        els.homeNotifCoursesText.textContent = "0 open review items, 0 pending Blueprint gaps, and 0 uncommitted local edits across active courses.";
        els.homeNotifCoursesList.classList.add("hidden");
      } else {
        const summaryParts = [];
        if (reviewOpenTotal > 0) {
          summaryParts.push(`${reviewOpenTotal} open review item${reviewOpenTotal === 1 ? "" : "s"}`);
        }
        if (bpPendingTotal > 0) {
          summaryParts.push(`${bpPendingTotal} pending Blueprint gap${bpPendingTotal === 1 ? "" : "s"}`);
        }
        if (uncommittedCoursesCount > 0) {
          summaryParts.push(`${uncommittedCoursesCount} course${uncommittedCoursesCount === 1 ? "" : "s"} with uncommitted local edits`);
        }
        els.homeNotifCoursesText.textContent = `${summaryParts.join(" · ")}.`;

        courseItems.forEach((item) => {
          const row = document.createElement("div");
          row.className = "home-notif-row";

          const main = document.createElement("div");
          main.className = "home-notif-row-main";
          const titleEl = document.createElement("span");
          titleEl.className = "home-notif-row-title";
          titleEl.textContent = item.title;
          titleEl.title = item.title;

          const metaParts = [];
          if (item.reviewOpen > 0) metaParts.push(`${item.reviewOpen} review`);
          if (item.bpPending > 0) metaParts.push(`${item.bpPending} Blueprint`);
          if (item.modifiedCount > 0) metaParts.push(`${item.modifiedCount} local edit${item.modifiedCount === 1 ? "" : "s"}`);
          const metaEl = document.createElement("span");
          metaEl.className = "home-notif-row-meta";
          metaEl.textContent = metaParts.join(" · ");
          main.append(titleEl, metaEl);

          const actions = document.createElement("div");
          actions.className = "home-notif-row-actions";
          if (item.bpPending > 0 && item.hasCourse) {
            const bpBtn = document.createElement("button");
            bpBtn.type = "button";
            bpBtn.className = "btn btn-outlined btn-xs";
            bpBtn.textContent = "Blueprint";
            bpBtn.addEventListener("click", () => {
              setHomeNotifPopoverOpen(false);
              openBlueprintPage(item.courseCode, { pushHash: true });
            });
            actions.appendChild(bpBtn);
          }
          if (item.modifiedCount > 0 && item.hasCourse) {
            const pushBtn = document.createElement("button");
            pushBtn.type = "button";
            pushBtn.className = "btn btn-outlined btn-xs";
            pushBtn.textContent = "Push";
            pushBtn.addEventListener("click", () => {
              setHomeNotifPopoverOpen(false);
              openGithubPublishPanel(item.courseCode);
            });
            actions.appendChild(pushBtn);
          }
          if (item.hasCourse) {
            const openBtn = document.createElement("button");
            openBtn.type = "button";
            openBtn.className = "btn btn-filled btn-xs";
            openBtn.textContent = "Open";
            openBtn.addEventListener("click", () => {
              openCourse(item.courseCode, item.defaultPage);
            });
            actions.appendChild(openBtn);
          }

          row.append(main, actions);
          els.homeNotifCoursesList.appendChild(row);
        });
        els.homeNotifCoursesList.classList.remove("hidden");
      }
    }

    // 2. Global Google Doc sync card across active courses (auto-checked + manual Check Docs)
    const gn = state.gdocsNotif || {};
    const gdocsItems = Array.isArray(gn.items) ? gn.items : [];
    const totalCheckedTabs = Number(gn.checkedTabsCount || 0);
    const totalGdocsConflicts = gdocsItems.reduce((sum, r) => sum + Number(r.conflicts_count || 0), 0);
    const hasGdocsErr = Boolean(gn.error);
    const gdocsAlerts = gdocsItems.length + (hasGdocsErr ? 1 : 0);

    if (els.homeNotifGdocsCard && els.homeNotifGdocsDot && els.homeNotifGdocsText && els.homeNotifGdocsList) {
      const hasGdocsUpdates = gdocsItems.length > 0;
      els.homeNotifGdocsCard.classList.toggle("is-error", hasGdocsErr || totalGdocsConflicts > 0);
      els.homeNotifGdocsCard.classList.toggle("is-alert", !hasGdocsErr && totalGdocsConflicts === 0 && hasGdocsUpdates);
      els.homeNotifGdocsDot.className = "notif-status-dot " + (
        (hasGdocsErr || totalGdocsConflicts > 0)
          ? "notif-status-dot--error"
          : hasGdocsUpdates
            ? "notif-status-dot--amber"
            : gn.lastCheckedAt
              ? "notif-status-dot--ok"
              : "notif-status-dot--muted"
      );
      if (els.homeNotifGdocsPill) {
        els.homeNotifGdocsPill.classList.toggle("hidden", gdocsAlerts === 0);
        els.homeNotifGdocsPill.textContent = hasGdocsUpdates
          ? `${gdocsItems.length} updated`
          : "Error";
      }
      if (els.homeNotifGdocsCheckBtn) {
        els.homeNotifGdocsCheckBtn.disabled = Boolean(gn.checking);
        els.homeNotifGdocsCheckBtn.textContent = gn.checking
          ? "Checking…"
          : (gn.lastCheckedAt ? "Check again" : "Check Google Docs");
      }

      els.homeNotifGdocsList.innerHTML = "";
      if (gn.checking && gdocsItems.length === 0) {
        els.homeNotifGdocsText.textContent = "Checking linked Google Doc tabs across active courses…";
        els.homeNotifGdocsList.classList.add("hidden");
      } else if (hasGdocsUpdates) {
        const checkedTime = (() => {
          if (!gn.lastCheckedAt) return "";
          const d = new Date(gn.lastCheckedAt);
          if (Number.isNaN(d.getTime())) return "";
          return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        })();
        const timeSuffix = gn.checking
          ? " · Still scanning remaining tabs…"
          : (checkedTime ? ` · Checked ${checkedTime}` : "");
        els.homeNotifGdocsText.textContent = `${gdocsItems.length} Google Doc tab${gdocsItems.length === 1 ? "" : "s"} ha${gdocsItems.length === 1 ? "s" : "ve"} edits to review and sync${timeSuffix}.`;

        gdocsItems.forEach((item) => {
          const row = document.createElement("div");
          row.className = "home-notif-row";
          const main = document.createElement("div");
          main.className = "home-notif-row-main";
          const titleEl = document.createElement("span");
          titleEl.className = "home-notif-row-title";
          titleEl.textContent = item.tab_label || item.page_label || item.md_file;
          titleEl.title = `${item.course_title || item.course_code} — ${titleEl.textContent}`;
          const metaEl = document.createElement("span");
          metaEl.className = "home-notif-row-meta";
          const coursePrefix = item.course_title ? `${item.course_title} · ` : "";
          metaEl.textContent = `${coursePrefix}${formatGdocsNotifMeta(item)}`;
          main.append(titleEl, metaEl);

          const actions = document.createElement("div");
          actions.className = "home-notif-row-actions";
          const reviewBtn = document.createElement("button");
          reviewBtn.type = "button";
          reviewBtn.className = "btn btn-filled btn-xs";
          reviewBtn.textContent = "Review & sync";
          reviewBtn.addEventListener("click", () => {
            openGdocsNotificationItem(item);
          });
          actions.appendChild(reviewBtn);
          row.append(main, actions);
          els.homeNotifGdocsList.appendChild(row);
        });
        els.homeNotifGdocsList.classList.remove("hidden");
      } else if (hasGdocsErr) {
        els.homeNotifGdocsText.textContent = gn.error;
        els.homeNotifGdocsList.classList.add("hidden");
      } else if (gn.lastCheckedAt) {
        const checkedTime = (() => {
          const d = new Date(gn.lastCheckedAt);
          if (Number.isNaN(d.getTime())) return "";
          return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
        })();
        const timeSuffix = checkedTime ? ` · Checked ${checkedTime}` : "";
        if (totalCheckedTabs === 0) {
          els.homeNotifGdocsText.textContent = `No linked Google Doc tabs found on active courses${timeSuffix}.`;
        } else {
          els.homeNotifGdocsText.textContent = `Checked ${totalCheckedTabs} Google Doc tab${totalCheckedTabs === 1 ? "" : "s"}: all up to date${timeSuffix}.`;
        }
        els.homeNotifGdocsList.classList.add("hidden");
      } else {
        els.homeNotifGdocsText.textContent = "Checking linked Google Doc tabs…";
        els.homeNotifGdocsList.classList.add("hidden");
      }
    }

    // 2b. GitHub Component library card
    const cu = state.componentUpdates || {};
    const cuData = cu.data || null;
    const cuBranches = Array.isArray(cuData && cuData.branches) ? cuData.branches : [];
    const cuUpdatedBranches = cuBranches.filter((b) => b && b.has_updates);
    const cuHasUpdates = Boolean(cuData && cuData.has_updates);
    const cuDismissed = Boolean(cuData && cuData.dismissed);
    const cuActiveAlert = Boolean(cuData && cuData.active_alert);
    const cuErr = String(cu.error || (cuData && cuData.error) || "").trim();
    const cuAlertCount = cuActiveAlert ? 1 : (cuErr ? 1 : 0);

    if (els.homeNotifComponentsCard && els.homeNotifComponentsDot && els.homeNotifComponentsText && els.homeNotifComponentsList) {
      els.homeNotifComponentsCard.classList.toggle("is-error", Boolean(cuErr));
      els.homeNotifComponentsCard.classList.toggle("is-alert", !cuErr && cuActiveAlert);
      els.homeNotifComponentsDot.className = "notif-status-dot " + (
        cuErr
          ? "notif-status-dot--error"
          : cuActiveAlert
            ? "notif-status-dot--amber"
            : (cuData && cuData.last_checked_at)
              ? "notif-status-dot--ok"
              : "notif-status-dot--muted"
      );
      if (els.homeNotifComponentsPill) {
        const showPill = Boolean(cuErr) || cuHasUpdates;
        els.homeNotifComponentsPill.classList.toggle("hidden", !showPill);
        if (cuErr) {
          els.homeNotifComponentsPill.textContent = "Error";
        } else if (cuDismissed) {
          els.homeNotifComponentsPill.textContent = "Dismissed";
        } else if (cuHasUpdates) {
          const n = Number(cuData.total_commits || 0);
          els.homeNotifComponentsPill.textContent = n > 0
            ? `${n} new`
            : `${Number(cuData.total_files || 0)} files`;
        }
      }
      if (els.homeNotifComponentsViewBtn) {
        els.homeNotifComponentsViewBtn.classList.toggle("hidden", !cuHasUpdates);
      }
      if (els.homeNotifComponentsCheckBtn) {
        els.homeNotifComponentsCheckBtn.disabled = Boolean(cu.checking);
        els.homeNotifComponentsCheckBtn.textContent = cu.checking ? "Checking…" : "Check GitHub";
      }

      els.homeNotifComponentsList.innerHTML = "";
      if (cu.checking && !cuData) {
        els.homeNotifComponentsText.textContent = "Checking GitHub component library…";
        els.homeNotifComponentsList.classList.add("hidden");
      } else if (cuErr) {
        els.homeNotifComponentsText.textContent = cuErr;
        els.homeNotifComponentsList.classList.add("hidden");
      } else if (cuHasUpdates) {
        const checkedTime = formatShortClockTime(cuData.last_checked_at);
        const suffix = cu.checking
          ? " · Checking GitHub…"
          : (checkedTime ? ` · Checked ${checkedTime}` : "");
        els.homeNotifComponentsText.textContent = buildComponentLibrarySummaryText(cuData) +
          (cuDismissed ? " (Dismissed until next update.)" : "") +
          (suffix ? ` ${suffix.replace(/^ · /, "")}.` : "");

        cuUpdatedBranches.forEach((b) => {
          const row = document.createElement("div");
          row.className = "home-notif-row";
          const main = document.createElement("div");
          main.className = "home-notif-row-main";
          const titleEl = document.createElement("span");
          titleEl.className = "home-notif-row-title";
          titleEl.textContent = b.ref;
          const metaEl = document.createElement("span");
          metaEl.className = "home-notif-row-meta";
          const parts = [];
          if (b.commit_count > 0) parts.push(`${b.commit_count} commit${b.commit_count === 1 ? "" : "s"}`);
          if (b.file_count > 0) parts.push(`${b.file_count} file${b.file_count === 1 ? "" : "s"}`);
          if (b.catalog_changed) parts.push("component_catalog.html");
          metaEl.textContent = parts.join(" · ");
          main.append(titleEl, metaEl);

          const actions = document.createElement("div");
          actions.className = "home-notif-row-actions";
          const viewBtn = document.createElement("button");
          viewBtn.type = "button";
          viewBtn.className = "btn btn-outlined btn-xs";
          viewBtn.textContent = "View";
          viewBtn.addEventListener("click", () => {
            setHomeNotifPopoverOpen(false);
            openCompUpdatesModal(b.ref);
          });
          actions.appendChild(viewBtn);
          row.append(main, actions);
          els.homeNotifComponentsList.appendChild(row);
        });
        els.homeNotifComponentsList.classList.toggle("hidden", cuUpdatedBranches.length === 0);
      } else if (cuData && cuData.last_checked_at) {
        const refs = Array.isArray(cuData.watched_refs) && cuData.watched_refs.length > 0
          ? cuData.watched_refs.join(" and ")
          : "origin/main";
        const checkedTime = formatShortClockTime(cuData.last_checked_at);
        const timePart = checkedTime ? ` Checked ${checkedTime}.` : "";
        const fetchWarn = cuData.fetch_ok === false && cuData.fetch_error
          ? ` (${cuData.fetch_error})`
          : "";
        els.homeNotifComponentsText.textContent = `Local component library matches ${refs}.${timePart}${fetchWarn}`;
        els.homeNotifComponentsList.classList.add("hidden");
      } else {
        els.homeNotifComponentsText.textContent = "Checking GitHub component library…";
        els.homeNotifComponentsList.classList.add("hidden");
      }
    }

    renderHomeComponentsUpdateBanner();

    // 3. System and GitHub backup card
    const as = state.autostart;
    const asData = as && as.data;
    const bkState = state.backup;
    const bkData = bkState && bkState.data;
    const autostartErr = Boolean(as && as.error);
    const backupErr = Boolean((bkState && bkState.error) || (bkData && bkData.last_error));
    const backupWarn = Boolean(bkData && (bkData.overall_state === "warn" || bkData.repo_missing));
    const autostartWarn = Boolean(asData && (asData.overall_state === "partial" || asData.overall_state === "off"));
    const systemError = autostartErr || backupErr;
    const systemWarning = !systemError && (backupWarn || autostartWarn);
    const systemAlertCount = (systemError || systemWarning) ? 1 : 0;

    if (els.homeNotifSystemCard && els.homeNotifSystemDot && els.homeNotifSystemText) {
      els.homeNotifSystemCard.classList.toggle("is-error", systemError);
      els.homeNotifSystemCard.classList.toggle("is-alert", systemWarning);
      els.homeNotifSystemDot.className = "notif-status-dot " + (
        systemError
          ? "notif-status-dot--error"
          : systemWarning
            ? "notif-status-dot--amber"
            : (asData || bkData)
              ? "notif-status-dot--ok"
              : "notif-status-dot--muted"
      );

      if (systemError) {
        els.homeNotifSystemText.textContent = (as && as.error) || (bkState && bkState.error) || (bkData && bkData.last_error) || "System or backup error detected.";
      } else if (bkData && bkData.repo_missing) {
        els.homeNotifSystemText.textContent = `GitHub backup repository ${bkData.remote_slug || "jafitzgerald-oss/cls-id-hub"} needs setup.`;
      } else {
        const sysParts = [];
        if (asData && asData.summary) sysParts.push(asData.summary);
        if (bkData && bkData.summary) sysParts.push(`Backup: ${bkData.summary}`);
        els.homeNotifSystemText.textContent = sysParts.length > 0
          ? `${sysParts.join(" · ")}.`
          : "Checking server and GitHub backup status…";
      }
    }

    // 4. Unified bell badge
    const totalAlerts = courseBadgeCount + gdocsAlerts + cuAlertCount + systemAlertCount;
    const hasRed = systemError || hasGdocsErr || totalGdocsConflicts > 0 || Boolean(cuErr);
    const hasAmber = !hasRed && (gdocsItems.length > 0 || cuActiveAlert || systemWarning || uncommittedCoursesCount > 0);
    const hasBlue = !hasRed && !hasAmber && (reviewOpenTotal > 0 || bpPendingTotal > 0);

    if (els.homeNotifBellBadge) {
      els.homeNotifBellBadge.classList.toggle("hidden", totalAlerts === 0);
      els.homeNotifBellBadge.classList.toggle("is-amber", hasAmber);
      els.homeNotifBellBadge.classList.toggle("is-blue", hasBlue);
      els.homeNotifBellBadge.textContent = totalAlerts > 99 ? "99+" : String(totalAlerts);
    }
    els.homeNotifBellBtn.title = totalAlerts > 0
      ? `Notifications (${totalAlerts} item${totalAlerts === 1 ? "" : "s"} needing attention)`
      : "Notifications: all clear";
    els.homeNotifBellBtn.setAttribute(
      "aria-label",
      totalAlerts > 0 ? `Notifications, ${totalAlerts} items needing attention` : "Notifications"
    );
  }

  function formatGdocsNotifMeta(item) {
    const parts = [];
    const edits = Number(item.remote_changes_count || 0);
    const conflicts = Number(item.conflicts_count || 0);
    const sugg = Number(item.pending_suggestions_count || 0);
    if (conflicts > 0) {
      parts.push(`${conflicts} conflict${conflicts === 1 ? "" : "s"}`);
    }
    if (edits > 0) {
      parts.push(`${edits} edited section${edits === 1 ? "" : "s"}`);
    }
    if (sugg > 0) {
      parts.push(`${sugg} suggestion${sugg === 1 ? "" : "s"}`);
    }
    if (parts.length === 0) {
      parts.push("Edits detected");
    }
    const by = String(item.last_modified_by || "").trim();
    if (by) {
      parts.push(`by ${by}`);
    }
    return parts.join(" · ");
  }

  function updateCheckDocsButtons() {
    const busy = Boolean(state.gdocsNotif && state.gdocsNotif.checking);
    const pairs = [
      [els.homeCheckDocsBtn, els.homeCheckDocsLabel],
      [els.viewerCheckDocsBtn, els.viewerCheckDocsLabel],
    ];
    pairs.forEach(([btn, lbl]) => {
      if (!btn) return;
      btn.disabled = busy;
      btn.classList.toggle("is-checking", busy);
      if (lbl) lbl.textContent = busy ? "Checking…" : "Check Docs";
    });
  }

  function clearGlobalGdocsNotifItem(courseCode, mdFile) {
    if (!courseCode || !mdFile || !state.gdocsNotif) return;
    const prev = Array.isArray(state.gdocsNotif.items) ? state.gdocsNotif.items : [];
    const next = prev.filter((it) => !(it.course_code === courseCode && it.md_file === mdFile));
    if (next.length !== prev.length) {
      state.gdocsNotif.items = next;
      renderHomeNotificationBell();
      renderNotificationBell();
    }
  }

  function syncLocalGdocsNotifItem(courseCode, mdFile, htmlFile, result) {
    if (!courseCode || !mdFile || !result || !result.ok || !state.gdocsNotif) return;
    if (!result.has_remote_changes) {
      clearGlobalGdocsNotifItem(courseCode, mdFile);
      return;
    }
    const course = getCourse(courseCode);
    const page = course && Array.isArray(course.pages)
      ? course.pages.find((p) => p.filename === htmlFile || p.markdown_file === mdFile)
      : null;
    const entry = {
      course_code: courseCode,
      course_title: (course && course.title) || courseCode,
      md_file: mdFile,
      html_file: htmlFile || (page && page.filename) || "",
      page_label: (page && page.label) || result.tab_label || mdFile,
      tab_id: result.tab_id || "",
      tab_label: result.tab_label || (page && page.label) || mdFile,
      doc_id: result.doc_id || "",
      doc_url: result.doc_url || "",
      has_remote_changes: true,
      has_direct_edits: Boolean(result.has_direct_edits),
      has_pending_suggestions: Boolean(result.has_pending_suggestions),
      remote_changes_count: Number(result.remote_changes_count || 0),
      conflicts_count: Number(result.conflicts_count || 0),
      pending_suggestions_count: Number(result.pending_suggestions_count || 0),
      missing_baseline: Boolean(result.missing_baseline),
      last_modified_by: result.last_modified_by || "",
      last_modified_time: result.last_modified_time || "",
      checked_at: result.checked_at || new Date().toISOString(),
    };
    const prev = Array.isArray(state.gdocsNotif.items) ? state.gdocsNotif.items : [];
    const idx = prev.findIndex((it) => it.course_code === courseCode && it.md_file === mdFile);
    if (idx >= 0) {
      prev[idx] = { ...prev[idx], ...entry };
    } else {
      prev.push(entry);
    }
    state.gdocsNotif.items = prev;
    renderHomeNotificationBell();
    renderNotificationBell();
  }

  function openGdocsNotificationItem(item) {
    if (!item || !item.course_code) return;
    const course = getCourse(item.course_code);
    if (!course) {
      showToast(`Course ${item.course_code} is not loaded`);
      return;
    }
    const matchedPage = (course.pages || []).find(
      (p) => (item.html_file && p.filename === item.html_file) || (item.md_file && p.markdown_file === item.md_file)
    );
    const targetHtml = (matchedPage && matchedPage.filename) || item.html_file || course.default_page;
    setHomeNotifPopoverOpen(false);
    setNotifPopoverOpen(false);

    const alreadyThere = state.currentCourseCode === course.code && state.currentFilename === targetHtml;
    if (!alreadyThere) {
      selectPage(course.code, targetHtml, { pushHash: true, skipGdocsCheck: true });
    }
    window.setTimeout(() => {
      syncGdocsFromNotifications();
    }, alreadyThere ? 0 : 80);
  }

  function applyGlobalGdocsNotificationsPayload(data) {
    if (!data || typeof data !== "object") return;
    const gn = state.gdocsNotif;
    const wasChecking = gn.checking;
    gn.checking = Boolean(data.checking);
    gn.loaded = true;
    gn.lastCheckedAt = data.last_checked_at || gn.lastCheckedAt;
    gn.checkedTabsCount = Number(data.checked_tabs_count || 0);
    gn.coursesChecked = Number(data.courses_checked || 0);
    gn.error = data.error || "";
    gn.items = Array.isArray(data.items) ? data.items : [];

    if (gn.pollTimer) {
      window.clearTimeout(gn.pollTimer);
      gn.pollTimer = null;
    }
    if (gn.checking) {
      gn.pollTimer = window.setTimeout(() => {
        fetchGlobalGdocsNotifications({ auto: false });
      }, 1500);
    } else if (wasChecking && gn.manualToastPending) {
      gn.manualToastPending = false;
      if (gn.error) {
        showToast(gn.error, { duration: 5000, dismissible: true });
      } else if (gn.items.length > 0) {
        showToast(
          `Found Google Doc edits on ${gn.items.length} tab${gn.items.length === 1 ? "" : "s"} (checked ${gn.checkedTabsCount} tab${gn.checkedTabsCount === 1 ? "" : "s"}).`
        );
      } else {
        showToast(
          gn.checkedTabsCount > 0
            ? `Checked ${gn.checkedTabsCount} Google Doc tab${gn.checkedTabsCount === 1 ? "" : "s"}: all up to date.`
            : "No linked Google Doc tabs found on active courses."
        );
      }
    }

    updateCheckDocsButtons();
    renderHomeNotificationBell();
    renderNotificationBell();
  }

  async function fetchGlobalGdocsNotifications({ auto = true } = {}) {
    try {
      const qs = new URLSearchParams({ auto: auto ? "1" : "0" });
      const res = await fetch(`/api/gdocs/notifications?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      applyGlobalGdocsNotificationsPayload(data);
      return data;
    } catch (_) {
      return null;
    }
  }

  async function triggerGlobalGdocsCheck({ force = true, courseCode = "", showFeedback = true } = {}) {
    const gn = state.gdocsNotif;
    if (gn.checking) {
      if (showFeedback) showToast("Already checking Google Docs…");
      return;
    }
    gn.checking = true;
    gn.error = "";
    gn.manualToastPending = Boolean(showFeedback);
    updateCheckDocsButtons();
    renderHomeNotificationBell();
    renderNotificationBell();
    try {
      const res = await fetch("/api/gdocs/notifications/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: Boolean(force), course_code: courseCode || "" }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      applyGlobalGdocsNotificationsPayload(data);
    } catch (err) {
      gn.checking = false;
      gn.manualToastPending = false;
      gn.error = `Google Docs check failed: ${err.message}`;
      updateCheckDocsButtons();
      renderHomeNotificationBell();
      renderNotificationBell();
      if (showFeedback) showToast(gn.error, { duration: 5000, dismissible: true });
    }
  }

  function formatShortClockTime(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }

  function formatShortDate(isoStr) {
    if (!isoStr) return "";
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return "";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  }

  function buildComponentLibrarySummaryText(data) {
    if (!data || !data.has_updates) return "";
    const updatedBranches = (data.branches || []).filter((b) => b && b.has_updates);
    const refsLabel = updatedBranches.map((b) => b.ref).join(" and ") || "origin/main";
    const totalCommits = Number(data.total_commits || 0);
    const totalFiles = Number(data.total_files || 0);
    const targetDesc = data.catalog_changed
      ? "component_catalog.html and skills/pls_course_skills"
      : "skills/pls_course_skills";
    if (totalCommits > 0) {
      return `${totalCommits} new commit${totalCommits === 1 ? "" : "s"} updated ${targetDesc} on ${refsLabel}. Your local branch does not have these changes yet.`;
    }
    return `${totalFiles} file${totalFiles === 1 ? "" : "s"} changed in ${targetDesc} on ${refsLabel}. Your local branch does not have these changes yet.`;
  }

  function renderHomeComponentsUpdateBanner() {
    if (!els.homeComponentsUpdateBanner) return;
    const data = state.componentUpdates && state.componentUpdates.data;
    const show = Boolean(data && data.active_alert);
    els.homeComponentsUpdateBanner.classList.toggle("hidden", !show);
    if (!show) return;
    if (els.homeCompBannerTitle) {
      els.homeCompBannerTitle.textContent = "Component library updated on GitHub";
    }
    if (els.homeCompBannerText) {
      els.homeCompBannerText.textContent = buildComponentLibrarySummaryText(data);
    }
  }

  function buildComponentSyncPrompt(preferredRef = "") {
    const data = state.componentUpdates && state.componentUpdates.data;
    const branches = (data && data.branches ? data.branches : []).filter((b) => b && b.has_updates);
    const targetBranch = branches.find((b) => b.ref === preferredRef) || branches[0];
    const ref = (targetBranch && targetBranch.ref) || "origin/main";
    const fileCount = (targetBranch && targetBranch.file_count) || (data && data.total_files) || 0;
    const commitCount = (targetBranch && targetBranch.commit_count) || (data && data.total_commits) || 0;
    const localBr = (data && data.local_branch) || "my active branch";
    return [
      `Review the component library updates on ${ref} (${commitCount} commits, ${fileCount} files under skills/pls_course_skills/) compared to my local branch (${localBr}) in Partner enablement github.`,
      "1. Summarize what changed in component_catalog.html, lesson-shell.css, and course skills.",
      "2. Ask for my confirmation before pulling or merging anything into my local branch.",
      "3. Once approved, also update CLS ID Hub's Component Catalog (web/catalog.js) and Swap Component picker (component_swapper.py) to match any new or changed components.",
    ].join("\n");
  }

  async function copyComponentSyncPrompt(preferredRef = "") {
    const text = buildComponentSyncPrompt(preferredRef);
    try {
      await navigator.clipboard.writeText(text);
    } catch (_) {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    showToast("Copied Jetski sync prompt to clipboard");
  }

  function applyComponentUpdatesPayload(payload) {
    if (!payload || typeof payload !== "object") return;
    const cu = state.componentUpdates;
    const wasChecking = Boolean(cu.checking);
    cu.checking = Boolean(payload.checking);
    cu.error = String(payload.error || "").trim();
    cu.data = payload;

    if (cu.pollTimer) {
      window.clearTimeout(cu.pollTimer);
      cu.pollTimer = null;
    }
    if (cu.checking) {
      cu.pollTimer = window.setTimeout(() => {
        fetchComponentLibraryUpdates({ auto: false });
      }, 1500);
    } else if (wasChecking && cu.manualToastPending) {
      cu.manualToastPending = false;
      if (cu.error) {
        showToast(cu.error, { duration: 5000, dismissible: true });
      } else if (payload.has_updates) {
        const n = Number(payload.total_commits || 0);
        showToast(
          n > 0
            ? `Found ${n} new component library commit${n === 1 ? "" : "s"} on GitHub.`
            : `Found ${Number(payload.total_files || 0)} updated component library files on GitHub.`
        );
      } else {
        const refs = Array.isArray(payload.watched_refs) && payload.watched_refs.length
          ? payload.watched_refs.join(" and ")
          : "origin/main";
        showToast(`Local component library matches ${refs}.`);
      }
    }

    renderHomeNotificationBell();
    if (cu.modalOpen) {
      renderCompUpdatesModal();
    }
  }

  async function fetchComponentLibraryUpdates({ auto = true } = {}) {
    try {
      const qs = new URLSearchParams({ auto: auto ? "1" : "0" });
      const res = await fetch(`/api/components/updates?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      applyComponentUpdatesPayload(data);
      return data;
    } catch (_) {
      return null;
    }
  }

  async function triggerComponentLibraryCheck({ force = true, showFeedback = true } = {}) {
    const cu = state.componentUpdates;
    if (cu.checking) {
      if (showFeedback) showToast("Already checking GitHub component library…");
      return;
    }
    cu.checking = true;
    cu.error = "";
    cu.diffCache = {};
    cu.manualToastPending = Boolean(showFeedback);
    renderHomeNotificationBell();
    if (cu.modalOpen) renderCompUpdatesModal();
    try {
      const res = await fetch("/api/components/updates/check", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: Boolean(force) }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      applyComponentUpdatesPayload(data);
    } catch (err) {
      cu.checking = false;
      cu.manualToastPending = false;
      cu.error = `GitHub component check failed: ${err.message}`;
      renderHomeNotificationBell();
      if (cu.modalOpen) renderCompUpdatesModal();
      if (showFeedback) showToast(cu.error, { duration: 5000, dismissible: true });
    }
  }

  async function dismissComponentUpdates({ undo = false } = {}) {
    const data = state.componentUpdates && state.componentUpdates.data;
    const fp = (data && data.fingerprint) || "";
    try {
      const res = await fetch("/api/components/updates/dismiss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fingerprint: fp, undo: Boolean(undo) }),
      });
      const next = await res.json();
      if (!res.ok || !next.ok) {
        throw new Error(next.error || `HTTP ${res.status}`);
      }
      applyComponentUpdatesPayload(next);
      showToast(undo ? "Component library alert restored" : "Alert dismissed until the next GitHub update");
    } catch (err) {
      showToast(`Could not update alert status: ${err.message}`);
    }
  }

  function openCompUpdatesModal(preferredRef = "") {
    const cu = state.componentUpdates;
    cu.modalOpen = true;
    const branches = (cu.data && cu.data.branches ? cu.data.branches : []);
    const updated = branches.filter((b) => b && b.has_updates);
    if (preferredRef && branches.some((b) => b.ref === preferredRef)) {
      cu.selectedRef = preferredRef;
    } else if (updated.length > 0) {
      cu.selectedRef = updated[0].ref;
    } else if (branches.length > 0) {
      cu.selectedRef = branches[0].ref;
    } else {
      cu.selectedRef = "origin/main";
    }
    if (els.compUpdatesModal) {
      els.compUpdatesModal.classList.remove("hidden");
    }
    renderCompUpdatesModal();
  }

  function closeCompUpdatesModal() {
    state.componentUpdates.modalOpen = false;
    if (els.compUpdatesModal) {
      els.compUpdatesModal.classList.add("hidden");
    }
  }

  function renderCompUpdatesModal() {
    if (!els.compUpdatesModal || !state.componentUpdates.modalOpen) return;
    const cu = state.componentUpdates;
    const data = cu.data || {};
    const branches = Array.isArray(data.branches) ? data.branches : [];
    const activeBranch = branches.find((b) => b.ref === cu.selectedRef) || branches.find((b) => b.has_updates) || branches[0] || null;
    if (activeBranch) {
      cu.selectedRef = activeBranch.ref;
    }

    if (els.compUpdModalSubtitle) {
      const localBr = data.local_branch || "current branch";
      const checkedTime = formatShortClockTime(data.last_checked_at);
      els.compUpdModalSubtitle.textContent = `Local branch: ${localBr}${checkedTime ? ` · Checked ${checkedTime}` : ""}`;
    }

    if (els.compUpdRecheckBtn) {
      els.compUpdRecheckBtn.disabled = Boolean(cu.checking);
      els.compUpdRecheckBtn.textContent = cu.checking ? "Checking…" : "Check GitHub";
    }

    if (els.compUpdNotice) {
      const warnText = cu.error || (data.fetch_ok === false && data.fetch_error ? `Could not fetch latest refs from GitHub (${data.fetch_error}). Showing last locally fetched refs.` : "");
      els.compUpdNotice.classList.toggle("hidden", !warnText);
      els.compUpdNotice.textContent = warnText;
    }

    if (els.compUpdBranchTabs) {
      els.compUpdBranchTabs.innerHTML = "";
      els.compUpdBranchTabs.classList.toggle("hidden", branches.length <= 1);
      branches.forEach((b) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.role = "tab";
        btn.className = "comp-upd-tab" + (activeBranch && b.ref === activeBranch.ref ? " is-active" : "");
        btn.setAttribute("aria-selected", String(Boolean(activeBranch && b.ref === activeBranch.ref)));
        btn.textContent = b.has_updates
          ? `${b.ref} (${b.commit_count || b.file_count})`
          : `${b.ref} (up to date)`;
        btn.addEventListener("click", () => {
          cu.selectedRef = b.ref;
          renderCompUpdatesModal();
        });
        els.compUpdBranchTabs.appendChild(btn);
      });
    }

    // Commits list
    const commits = (activeBranch && Array.isArray(activeBranch.commits)) ? activeBranch.commits : [];
    if (els.compUpdCommitsCount) {
      els.compUpdCommitsCount.textContent = `${commits.length} commit${commits.length === 1 ? "" : "s"}`;
    }
    if (els.compUpdCommitsList) {
      els.compUpdCommitsList.innerHTML = "";
      if (commits.length === 0) {
        const empty = document.createElement("p");
        empty.className = "notif-card-text";
        empty.textContent = activeBranch && !activeBranch.has_updates
          ? `No unmerged component library commits on ${activeBranch.ref}.`
          : "No individual commits listed.";
        els.compUpdCommitsList.appendChild(empty);
      } else {
        const ghBase = data.github_https_url || "";
        commits.forEach((c) => {
          const row = document.createElement("div");
          row.className = "comp-upd-commit-row";

          const main = document.createElement("div");
          main.className = "comp-upd-commit-main";
          if (ghBase && c.sha) {
            const link = document.createElement("a");
            link.className = "comp-upd-sha";
            link.href = `${ghBase}/commit/${c.sha}`;
            link.target = "_blank";
            link.rel = "noopener";
            link.textContent = c.short_sha || c.sha.slice(0, 7);
            main.appendChild(link);
          } else {
            const sha = document.createElement("span");
            sha.className = "comp-upd-sha";
            sha.textContent = c.short_sha || "";
            main.appendChild(sha);
          }
          const subj = document.createElement("span");
          subj.className = "comp-upd-subject";
          subj.textContent = c.subject || "";
          main.appendChild(subj);

          const meta = document.createElement("span");
          meta.className = "comp-upd-commit-meta";
          const dtStr = formatShortDate(c.date);
          meta.textContent = [c.author, dtStr].filter(Boolean).join(" · ");

          row.append(main, meta);
          els.compUpdCommitsList.appendChild(row);
        });
      }
    }

    // Files list
    const files = (activeBranch && Array.isArray(activeBranch.files)) ? activeBranch.files : [];
    if (els.compUpdFilesCount) {
      els.compUpdFilesCount.textContent = `${files.length} file${files.length === 1 ? "" : "s"}`;
    }
    if (els.compUpdFilesList) {
      els.compUpdFilesList.innerHTML = "";
      if (files.length === 0) {
        const li = document.createElement("li");
        li.className = "comp-upd-file-row";
        li.textContent = "0 changed files under skills/pls_course_skills.";
        els.compUpdFilesList.appendChild(li);
      } else {
        files.forEach((f) => {
          const li = document.createElement("li");
          const isCat = f.path === data.catalog_rel_path || String(f.path || "").endsWith("/component_catalog.html");
          li.className = "comp-upd-file-row" + (isCat ? " is-catalog" : "");
          const st = String(f.status || "M").charAt(0).toUpperCase();
          const stBadge = document.createElement("span");
          stBadge.className = `comp-upd-file-status comp-upd-file-status--${st}`;
          stBadge.textContent = f.status || "M";
          const pathEl = document.createElement("span");
          pathEl.className = "comp-upd-file-path";
          pathEl.textContent = f.path;
          li.append(stBadge, pathEl);
          els.compUpdFilesList.appendChild(li);
        });
      }
    }

    // Diff preview area
    const refKey = activeBranch ? activeBranch.ref : "";
    const cachedDiff = refKey ? cu.diffCache[refKey] : null;
    if (els.compUpdDiffPre) {
      if (cachedDiff) {
        const header = cachedDiff.stat ? `${cachedDiff.stat}\n\n` : "";
        const footer = cachedDiff.truncated ? "\n\n... (Diff truncated for preview)" : "";
        els.compUpdDiffPre.textContent = `${header}${cachedDiff.diff || "No textual diff available."}${footer}`;
        els.compUpdDiffPre.classList.remove("hidden");
      } else {
        els.compUpdDiffPre.textContent = "";
        els.compUpdDiffPre.classList.add("hidden");
      }
    }
    if (els.compUpdLoadDiffBtn) {
      els.compUpdLoadDiffBtn.classList.toggle("hidden", !activeBranch || !activeBranch.has_updates);
      els.compUpdLoadDiffBtn.disabled = Boolean(cu.loadingDiff);
      els.compUpdLoadDiffBtn.textContent = cu.loadingDiff
        ? "Loading diff…"
        : (cachedDiff ? "Hide full diff" : "Show full diff");
    }

    // Dismiss button
    if (els.compUpdDismissBtn) {
      els.compUpdDismissBtn.classList.toggle("hidden", !data.has_updates);
      els.compUpdDismissBtn.textContent = data.dismissed ? "Restore dashboard alert" : "Dismiss until next update";
    }
  }

  async function toggleCompUpdatesDiff() {
    const cu = state.componentUpdates;
    const ref = cu.selectedRef;
    if (!ref || cu.loadingDiff) return;
    if (cu.diffCache[ref]) {
      delete cu.diffCache[ref];
      renderCompUpdatesModal();
      return;
    }
    cu.loadingDiff = true;
    renderCompUpdatesModal();
    try {
      const qs = new URLSearchParams({ ref });
      const res = await fetch(`/api/components/updates/diff?${qs.toString()}`, { cache: "no-store" });
      const payload = await res.json();
      if (!res.ok || !payload.ok) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }
      cu.diffCache[ref] = payload;
    } catch (err) {
      showToast(`Could not load diff: ${err.message}`);
    } finally {
      cu.loadingDiff = false;
      renderCompUpdatesModal();
    }
  }

  async function fetchAutostartStatus({ silent = false } = {}) {
    if (!els.autostartBtn) return;
    state.autostart.loading = true;
    state.autostart.error = "";
    renderAutostartUi();
    try {
      const res = await fetch("/api/autostart", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      state.autostart.data = data;
    } catch (err) {
      state.autostart.error = `Could not check auto-start status (${err.message})`;
      if (!silent) showToast(state.autostart.error);
    } finally {
      state.autostart.loading = false;
      renderAutostartUi();
    }
  }

  async function toggleAutostartEnabled() {
    if (state.autostart.saving) return;
    const current = state.autostart.data;
    const nextEnabled = !(current && current.all_enabled);
    state.autostart.saving = true;
    state.autostart.error = "";
    renderAutostartUi();
    try {
      const res = await fetch("/api/autostart", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data && data.status) state.autostart.data = data.status;
        throw new Error(data.error || data.message || `HTTP ${res.status}`);
      }
      state.autostart.data = data;
      showToast(data.message || (nextEnabled ? "Auto-start on login enabled" : "Auto-start on login turned off"));
    } catch (err) {
      state.autostart.error = err.message || "Could not update auto-start setting";
      showToast(state.autostart.error);
    } finally {
      state.autostart.saving = false;
      renderAutostartUi();
    }
  }

  async function verifyAutostartServer() {
    if (state.autostart.verifying) return;
    state.autostart.verifying = true;
    state.autostart.error = "";
    renderAutostartUi();
    try {
      const res = await fetch("/api/autostart/ensure", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `HTTP ${res.status}`);
      }
      state.autostart.data = data;
      showToast(data.message || "Verified CLS ID Hub status");
    } catch (err) {
      state.autostart.error = `Could not verify server (${err.message})`;
      showToast(state.autostart.error);
    } finally {
      state.autostart.verifying = false;
      renderAutostartUi();
    }
  }

  if (els.autostartBtn) {
    els.autostartBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setAutostartPopoverOpen(!state.autostart.open);
    });
  }
  if (els.autostartCloseBtn) {
    els.autostartCloseBtn.addEventListener("click", () => {
      setAutostartPopoverOpen(false);
    });
  }
  if (els.autostartSwitch) {
    els.autostartSwitch.addEventListener("click", () => {
      toggleAutostartEnabled();
    });
  }
  if (els.autostartVerifyBtn) {
    els.autostartVerifyBtn.addEventListener("click", () => {
      verifyAutostartServer();
    });
  }
  if (els.backupNowBtn) {
    els.backupNowBtn.addEventListener("click", () => {
      runGithubBackupNow();
    });
  }
  if (els.backupTimerSwitch) {
    els.backupTimerSwitch.addEventListener("click", () => {
      toggleDailyBackupTimer();
    });
  }
  if (els.homeNotifBellBtn) {
    els.homeNotifBellBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setHomeNotifPopoverOpen(!state.homeNotif.open);
    });
  }
  if (els.homeNotifPopoverClose) {
    els.homeNotifPopoverClose.addEventListener("click", () => {
      setHomeNotifPopoverOpen(false);
    });
  }
  if (els.homeNotifGdocsCheckBtn) {
    els.homeNotifGdocsCheckBtn.addEventListener("click", () => {
      triggerGlobalGdocsCheck({ force: true, showFeedback: true });
    });
  }
  if (els.homeNotifComponentsCheckBtn) {
    els.homeNotifComponentsCheckBtn.addEventListener("click", () => {
      triggerComponentLibraryCheck({ force: true, showFeedback: true });
    });
  }
  if (els.homeNotifComponentsViewBtn) {
    els.homeNotifComponentsViewBtn.addEventListener("click", () => {
      setHomeNotifPopoverOpen(false);
      openCompUpdatesModal();
    });
  }
  if (els.homeCompBannerViewBtn) {
    els.homeCompBannerViewBtn.addEventListener("click", () => {
      openCompUpdatesModal();
    });
  }
  if (els.homeCompBannerCopyBtn) {
    els.homeCompBannerCopyBtn.addEventListener("click", () => {
      copyComponentSyncPrompt();
    });
  }
  if (els.homeCompBannerDismissBtn) {
    els.homeCompBannerDismissBtn.addEventListener("click", () => {
      dismissComponentUpdates({ undo: false });
    });
  }
  if (els.compUpdCloseBtn) {
    els.compUpdCloseBtn.addEventListener("click", closeCompUpdatesModal);
  }
  if (els.compUpdDoneBtn) {
    els.compUpdDoneBtn.addEventListener("click", closeCompUpdatesModal);
  }
  if (els.compUpdatesModal) {
    els.compUpdatesModal.addEventListener("click", (e) => {
      if (e.target === els.compUpdatesModal) closeCompUpdatesModal();
    });
  }
  if (els.compUpdRecheckBtn) {
    els.compUpdRecheckBtn.addEventListener("click", () => {
      triggerComponentLibraryCheck({ force: true, showFeedback: true });
    });
  }
  if (els.compUpdLoadDiffBtn) {
    els.compUpdLoadDiffBtn.addEventListener("click", () => {
      toggleCompUpdatesDiff();
    });
  }
  if (els.compUpdCopyPromptBtn) {
    els.compUpdCopyPromptBtn.addEventListener("click", () => {
      copyComponentSyncPrompt(state.componentUpdates.selectedRef);
    });
  }
  if (els.compUpdDismissBtn) {
    els.compUpdDismissBtn.addEventListener("click", () => {
      const isDismissed = Boolean(state.componentUpdates.data && state.componentUpdates.data.dismissed);
      dismissComponentUpdates({ undo: isDismissed });
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.componentUpdates.modalOpen) {
      closeCompUpdatesModal();
    }
  });
  if (els.homeCheckDocsBtn) {
    els.homeCheckDocsBtn.addEventListener("click", () => {
      triggerGlobalGdocsCheck({ force: true, showFeedback: true });
    });
  }
  if (els.viewerCheckDocsBtn) {
    els.viewerCheckDocsBtn.addEventListener("click", () => {
      triggerGlobalGdocsCheck({ force: true, courseCode: state.currentCourseCode || "", showFeedback: true });
      if (getLinkedGdocsTarget() && !state.gdocsChecking && !state.gdocsSyncing) {
        checkGdocsForCurrentPage({ manual: false, force: true });
      }
    });
  }
  if (els.homeNotifSystemOpenBtn) {
    els.homeNotifSystemOpenBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      setHomeNotifPopoverOpen(false);
      setAutostartPopoverOpen(true);
    });
  }
  document.addEventListener("click", (e) => {
    if (state.homeNotif.open && els.homeNotifWrap && !els.homeNotifWrap.contains(e.target)) {
      setHomeNotifPopoverOpen(false);
    }
    if (state.autostart.open && els.autostartWrap && !els.autostartWrap.contains(e.target)) {
      setAutostartPopoverOpen(false);
    }
  });

  document.addEventListener("click", (e) => {
    if (!state.openTopbarMenu) return;
    if (
      (els.menuEditWrap && els.menuEditWrap.contains(e.target)) ||
      (els.menuReviewWrap && els.menuReviewWrap.contains(e.target)) ||
      (els.menuPublishWrap && els.menuPublishWrap.contains(e.target))
    ) {
      return;
    }
    closeAllTopbarMenus();
  });
  window.addEventListener("blur", () => {
    if (state.openTopbarMenu) closeAllTopbarMenus();
  });
  window.addEventListener("resize", scheduleSplitHeaderSync);
  if (els.splitRightDiffBtn) {
    els.splitRightDiffBtn.addEventListener("click", () => {
      const scope = els.splitRightDiffBtn.dataset.diffScope || "";
      if (!scope) return;
      openGitDiffPreviewModal({
        scope,
        label: `Git diff — ${state.currentFilename || "Current page"}`,
      });
    });
  }
  if (typeof ResizeObserver === "function") {
    const splitHeaderRo = new ResizeObserver(() => {
      if (state.splitOpen) scheduleSplitHeaderSync();
    });
    if (els.markdownPane) splitHeaderRo.observe(els.markdownPane);
    if (els.splitRightHeader) splitHeaderRo.observe(els.splitRightHeader);
  }

  document.documentElement.classList.remove("dark-mode");
  if (isJetskiSidecar()) {
    if (els.homeJetskiSplitBtn) els.homeJetskiSplitBtn.classList.remove("hidden");
    // Keep CLS ID Hub crisp light-only even if Jetski host is in dark mode
    document.body.style.background = "";
    document.body.style.color = "";
    document.body.style.fontFamily = "";
  }
  applySplitRatio(state.splitRatio, { persist: false });
  ensureComponentRegistry();
  fetchAutostartStatus({ silent: true });
  fetchBackupStatus({ silent: true });
  function renderDeskSelectors() {
    const desks = state.desks || [];
    const active = state.activeDesk || desks.find((d) => d.is_active) || desks[0] || null;
    const targets = [els.homeDeskSelect, els.viewerDeskSelect].filter(Boolean);
    targets.forEach((sel) => {
      sel.innerHTML = "";
      desks.forEach((d) => {
        const opt = document.createElement("option");
        opt.value = d.path;
        const dirtyTag = d.dirty_count > 0 ? ` (${d.dirty_count} edited)` : "";
        opt.textContent = `${d.short_label}${dirtyTag}`;
        if (active && d.path === active.path) opt.selected = true;
        sel.appendChild(opt);
      });
      const manageOpt = document.createElement("option");
      manageOpt.value = "__manage__";
      manageOpt.textContent = "Manage desks...";
      sel.appendChild(manageOpt);
      if (active) sel.value = active.path;
    });
  }

  function showDesksNotice(msg, kind = "info") {
    if (!els.desksNotice) return;
    if (!msg) {
      els.desksNotice.classList.add("hidden");
      els.desksNotice.textContent = "";
      return;
    }
    els.desksNotice.className = `desks-notice desks-notice--${kind}`;
    els.desksNotice.textContent = msg;
    els.desksNotice.classList.remove("hidden");
  }

  function renderDesksModalList() {
    if (!els.desksList) return;
    els.desksList.innerHTML = "";
    (state.desks || []).forEach((d) => {
      const card = document.createElement("div");
      card.className = "desk-card" + (d.is_active ? " is-active" : "");
      const statusBadge = d.is_active
        ? `<span class="desk-pill desk-pill--active">Active desk</span>`
        : `<span class="desk-pill desk-pill--idle">Standby</span>`;
      const dirtyText = d.dirty_count > 0 ? `${d.dirty_count} edited` : "Clean";
      const dirtyCls = d.dirty_count > 0 ? "desk-pill--warn" : "desk-pill--ok";
      const coursePreview = (d.course_codes || []).length > 0
        ? `<span>Courses (${d.course_codes.length}): <code>${escapeHtml(d.course_codes.slice(0, 6).join(", "))}${d.course_codes.length > 6 ? " ..." : ""}</code></span>`
        : `<span>No course HTML folders found</span>`;

      card.innerHTML = `
        <div class="desk-card-main">
          <div class="desk-card-head">
            <strong>${escapeHtml(d.label)}</strong>
            ${statusBadge}
            <span class="desk-pill ${dirtyCls}">${escapeHtml(dirtyText)}</span>
          </div>
          <div class="desk-card-meta">
            <span>Branch: <code>${escapeHtml(d.branch || d.short_sha || "detached")}</code></span>
            <span>Folder: <code>${escapeHtml(d.path)}</code></span>
          </div>
          <div class="desk-card-meta">${coursePreview}</div>
        </div>
        <div class="desk-card-actions">
          <button type="button" class="btn ${d.is_active ? "btn-outlined" : "btn-filled"} btn-compact" data-desk-switch="${escapeHtml(d.path)}" ${d.is_active ? "disabled" : ""}>
            ${d.is_active ? "Active" : "Switch to desk"}
          </button>
          ${d.can_remove
            ? `<button type="button" class="btn btn-outlined btn-compact desk-remove-btn" data-desk-remove="${escapeHtml(d.path)}" ${d.dirty_count > 0 ? 'disabled title="Commit or discard uncommitted edits before removing"' : ""}>Remove</button>`
            : `<span class="desk-protected-note">${d.is_main ? "Protected main desk" : ""}</span>`}
        </div>
      `;
      els.desksList.appendChild(card);
    });

    els.desksList.querySelectorAll("[data-desk-switch]").forEach((btn) => {
      btn.addEventListener("click", () => switchActiveDesk(btn.dataset.deskSwitch));
    });
    els.desksList.querySelectorAll("[data-desk-remove]").forEach((btn) => {
      btn.addEventListener("click", () => removeWorktreeDesk(btn.dataset.deskRemove));
    });
  }

  async function fetchDesks({ includeBranches = false } = {}) {
    try {
      const url = includeBranches ? "/api/desks?branches=1" : "/api/desks";
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      state.desks = Array.isArray(data.desks) ? data.desks : [];
      state.activeDesk = data.active_desk || state.desks[0] || null;
      if (Array.isArray(data.remote_branches)) {
        state.desksRemoteBranches = data.remote_branches;
        if (els.desksBranchDatalist) {
          els.desksBranchDatalist.innerHTML = "";
          data.remote_branches.forEach((b) => {
            const opt = document.createElement("option");
            opt.value = b.replace(/^origin\//, "");
            els.desksBranchDatalist.appendChild(opt);
          });
        }
      }
      renderDeskSelectors();
      if (state.desksModalOpen) renderDesksModalList();
    } catch (_) {
      // Non-fatal
    }
  }

  async function switchActiveDesk(pathOrId) {
    if (!pathOrId || pathOrId === "__manage__") {
      openDesksModal();
      renderDeskSelectors();
      return;
    }
    if (!confirmDiscardUnsaved({ actionLabel: "switch desks" })) {
      renderDeskSelectors();
      return;
    }
    try {
      showDesksNotice("Switching active desk...", "info");
      const res = await fetch("/api/desks/select", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: pathOrId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      state.desks = data.desks || state.desks;
      state.activeDesk = data.active_desk || null;
      renderDeskSelectors();
      if (state.desksModalOpen) renderDesksModalList();

      await fetchCourses({ silent: false });
      fetchHomePeerReviews();
      if (state.currentCourseCode) {
        const stillExists = getCourse(state.currentCourseCode);
        if (stillExists) {
          openCourse(state.currentCourseCode, state.currentFilename);
        } else {
          window.location.hash = "#/";
          showHome();
        }
      } else {
        renderHome();
      }
      showDesksNotice(`Switched to ${state.activeDesk ? state.activeDesk.label : "selected desk"}.`, "ok");
      showToast(`Switched to ${state.activeDesk ? state.activeDesk.short_label : "desk"}`);
    } catch (err) {
      showDesksNotice(err.message || "Could not switch desk", "error");
      showToast(err.message || "Could not switch desk");
      renderDeskSelectors();
    }
  }

  async function createWorktreeDesk() {
    const branch = (els.desksNewBranch ? els.desksNewBranch.value : "").trim();
    const folder = (els.desksNewFolder ? els.desksNewFolder.value : "").trim();
    const createNew = Boolean(els.desksCreateNewBranch && els.desksCreateNewBranch.checked);
    if (!branch) {
      showDesksNotice("Enter a branch name first.", "error");
      return;
    }
    if (els.desksCreateBtn) {
      els.desksCreateBtn.disabled = true;
      els.desksCreateBtn.textContent = "Creating desk...";
    }
    try {
      showDesksNotice(`Creating desk for ${branch}...`, "info");
      const res = await fetch("/api/desks/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ branch, folder_name: folder, create_new_branch: createNew, switch_to: true }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      state.desks = data.desks || [];
      state.activeDesk = data.active_desk || null;
      if (els.desksNewBranch) els.desksNewBranch.value = "";
      if (els.desksNewFolder) els.desksNewFolder.value = "";
      renderDeskSelectors();
      renderDesksModalList();
      await fetchCourses({ silent: false });
      renderHome();
      showDesksNotice(`Created and switched to ${data.desk ? data.desk.label : branch}.`, "ok");
      showToast(`Created ${data.desk ? data.desk.short_label : "new desk"}`);
    } catch (err) {
      showDesksNotice(err.message || "Could not create desk", "error");
    } finally {
      if (els.desksCreateBtn) {
        els.desksCreateBtn.disabled = false;
        els.desksCreateBtn.textContent = "Create and switch desk";
      }
    }
  }

  async function removeWorktreeDesk(deskPath) {
    const target = (state.desks || []).find((d) => d.path === deskPath);
    if (!target) return;
    if (!window.confirm(`Remove ${target.label} (${target.path})? The Git branch stays intact on GitHub and locally.`)) return;
    try {
      showDesksNotice(`Removing ${target.short_label}...`, "info");
      const res = await fetch("/api/desks/remove", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: deskPath }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
      state.desks = data.desks || [];
      state.activeDesk = data.active_desk || null;
      renderDeskSelectors();
      renderDesksModalList();
      await fetchCourses({ silent: false });
      renderHome();
      showDesksNotice(`Removed ${target.short_label}.`, "ok");
      showToast(`Removed ${target.short_label}`);
    } catch (err) {
      showDesksNotice(err.message || "Could not remove desk", "error");
    }
  }

  function openDesksModal() {
    if (!els.desksModal) return;
    state.desksModalOpen = true;
    showDesksNotice("");
    els.desksModal.classList.remove("hidden");
    renderDesksModalList();
    fetchDesks({ includeBranches: true });
  }

  function closeDesksModal() {
    if (!els.desksModal) return;
    state.desksModalOpen = false;
    els.desksModal.classList.add("hidden");
    renderDeskSelectors();
  }

  if (els.homeDeskSelect) {
    els.homeDeskSelect.addEventListener("change", () => switchActiveDesk(els.homeDeskSelect.value));
  }
  if (els.viewerDeskSelect) {
    els.viewerDeskSelect.addEventListener("change", () => switchActiveDesk(els.viewerDeskSelect.value));
  }
  if (els.homeManageDesksBtn) {
    els.homeManageDesksBtn.addEventListener("click", openDesksModal);
  }
  if (els.desksCloseBtn) els.desksCloseBtn.addEventListener("click", closeDesksModal);
  if (els.desksDoneBtn) els.desksDoneBtn.addEventListener("click", closeDesksModal);
  if (els.desksRefreshBtn) els.desksRefreshBtn.addEventListener("click", () => fetchDesks({ includeBranches: true }));
  if (els.desksCreateBtn) els.desksCreateBtn.addEventListener("click", createWorktreeDesk);
  if (els.desksModal) {
    els.desksModal.addEventListener("click", (e) => {
      if (e.target === els.desksModal) closeDesksModal();
    });
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.desksModalOpen) closeDesksModal();
  });

  function renderHomePeerReviews() {
    if (!els.peerReviewsSection || !els.peerReviewsList) return;
    const active = Array.isArray(state.homePeerReviews) ? state.homePeerReviews : [];
    const activeDesk = getActiveDesk();

    if (els.homePeerReviewCount) {
      els.homePeerReviewCount.textContent = String(active.length);
      els.homePeerReviewCount.classList.toggle("hidden", active.length === 0);
    }

    if (active.length === 0) {
      els.peerReviewsSection.classList.add("hidden");
      els.peerReviewsList.innerHTML = "";
      return;
    }

    els.peerReviewsList.innerHTML = "";
    active.forEach((r) => {
      const row = document.createElement("div");
      row.className = "home-pr-row";
      const parity = r.parity || {};
      const counts = r.counts || {};
      const wt = r.worktree || {};
      const fm = r.fix_mode || {};
      const gs = r.google_sheet || {};
      const parityText =
        parity.mode === "gcs_vs_github"
          ? (parity.all_matched
              ? `Parity ${parity.matched_count}/${parity.total_gcs} matched`
              : `Parity ${parity.matched_count}/${parity.total_gcs}`)
          : "Branch preview";
      const parityClass = parity.all_matched ? "home-pr-parity--ok" : "home-pr-parity--warn";
      const sourceText = fm.desk_path || (wt.exists ? wt.path : "Worktree removed");
      const branchText = parity.matched_branch || wt.branch || "";

      const desks = state.desks || [];
      let matchedDesk = null;
      if (fm.desk_path) {
        matchedDesk = desks.find((d) => d.path === fm.desk_path) || null;
      }
      if (!matchedDesk && r.course_code) {
        matchedDesk = resolveCourseDesk(r.course_code);
      }
      let deskBadgeHtml = "";
      if (matchedDesk && activeDesk && matchedDesk.path === activeDesk.path) {
        deskBadgeHtml = `<span class="home-pr-desk-pill home-pr-desk-pill--match">On active desk (${escapeHtml(formatDeskShortTag(activeDesk))})</span>`;
      } else if (matchedDesk) {
        deskBadgeHtml = `<button type="button" class="home-pr-desk-pill home-pr-desk-pill--other" data-pr-switch-desk="${escapeHtml(matchedDesk.path)}" title="Switch active Desk to ${escapeHtml(matchedDesk.short_label || matchedDesk.label)}">Switch to ${escapeHtml(formatDeskShortTag(matchedDesk))}</button>`;
      }

      row.innerHTML = `
        <div class="home-pr-info">
          <div class="home-pr-title-row">
            <span class="home-pr-title">${escapeHtml(r.course_title || r.course_code)}</span>
            <code class="home-pr-code">${escapeHtml(r.course_code)}</code>
            ${deskBadgeHtml}
            <span class="home-pr-parity ${parityClass}">
              <span class="home-pr-dot" aria-hidden="true"></span>
              <span>${escapeHtml(parityText)}</span>
            </span>
          </div>
          <div class="home-pr-meta">
            ${branchText ? `<span>Branch: <code>${escapeHtml(branchText)}</code></span>` : ""}
            <span>Source: <code>${escapeHtml(sourceText)}</code></span>
            <span class="home-pr-counts">Findings: ${counts.p0 || 0} P0, ${counts.p1 || 0} P1, ${counts.p2 || 0} P2, ${counts.tech || 0} TA check</span>
          </div>
        </div>
        <div class="home-pr-actions">
          ${gs.spreadsheet_url ? `<a class="btn btn-outlined btn-compact" href="${escapeHtml(gs.spreadsheet_url)}" target="_blank" rel="noopener">Google Sheet</a>` : ""}
          <a class="btn btn-filled btn-compact" href="/peer-review#/${encodeURIComponent(r.course_code)}">Open studio</a>
        </div>
      `;
      row.querySelectorAll("[data-pr-switch-desk]").forEach((btn) => {
        btn.addEventListener("click", () => switchActiveDesk(btn.dataset.prSwitchDesk));
      });
      els.peerReviewsList.appendChild(row);
    });
    els.peerReviewsSection.classList.remove("hidden");
  }

  async function fetchHomePeerReviews() {
    if (!els.peerReviewsSection || !els.peerReviewsList) return;
    try {
      const res = await fetch("/api/peer-reviews", { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      state.homePeerReviews = (data.reviews || []).filter((r) => r && r.status === "active");
      renderHomePeerReviews();
      if (!state.currentCourseCode && els.bannerPrLink && els.bannerCode) {
        const topActive = state.courses.find((c) => c.active);
        const matchedPr = topActive
          ? state.homePeerReviews.find((r) => r && r.course_code === topActive.code)
          : null;
        if (matchedPr) {
          els.bannerPrLink.href = `/peer-review#/${encodeURIComponent(topActive.code)}`;
          els.bannerPrLink.classList.remove("hidden");
        } else {
          els.bannerPrLink.classList.add("hidden");
        }
      }
    } catch (_) {
      // Non-fatal: keep Home responsive if peer-review endpoint is unavailable
    }
  }

  Promise.all([fetchDesks(), fetchCourses(), fetchWorkTracker({ silent: true }), fetchHomePeerReviews()]).then(() => {
    applyRouteFromHash();
    fetchGlobalGdocsNotifications({ auto: true });
    fetchComponentLibraryUpdates({ auto: true });
  });
})();
