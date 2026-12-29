/* ==========================================================================
   SmartHR Manager — Main Application Controller (All 9 HRM Modules + RBAC)
   ========================================================================== */

(function () {
  const state = {
    isAuthenticated: false,
    currentRole: 'hr', // 'hr' | 'executive' | 'manager' | 'employee'
    currentView: 'dashboard',
    selectedEmpId: 'EMP-004',
    profileTab: 'personal',
    empSearch: '',
    empDeptFilter: 'all',
    empStatusFilter: 'all',
    leaveStatusFilter: 'all',
    notifFilter: 'all',
    securityUnlocked: false,
    payrollSelectedEmpId: 'EMP-004',
    payrollSearch: '',
    perfSelectedEmpId: 'EMP-004',
    perfSearch: '',
    tempSelfAvatarUrl: undefined,
    selectedWorkMode: 'สำนักงานใหญ่',
    gridVisible: false
  };

  const TODAY_DATE_LABEL = '28 ธ.ค. 2569';

  // Strict Information Hierarchy Order:
  // Dashboard -> Employee -> Attendance -> Leave -> Payroll -> Performance -> Recruitment -> Announcements -> Reports
  const NAV_ITEMS = [
    { id: 'dashboard', group: 'หลัก (Information Hierarchy)', label: 'Dashboard ภาพรวม', mobileLabel: 'ภาพรวม', icon: 'dashboard' },
    { id: 'employees', group: 'หลัก (Information Hierarchy)', label: 'ข้อมูลบุคลากร (Employee)', mobileLabel: 'บุคลากร', icon: 'employees' },
    { id: 'profile', group: 'หลัก (Information Hierarchy)', label: 'ข้อมูลส่วนตัวของฉัน', mobileLabel: 'โปรไฟล์', icon: 'profile' },
    { id: 'attendance', group: 'หลัก (Information Hierarchy)', label: 'เวลาเข้า–ออกงาน (Attendance)', mobileLabel: 'ลงเวลา', icon: 'attendance' },
    { id: 'leave', group: 'หลัก (Information Hierarchy)', label: 'จัดการวันลาและอนุมัติ (Leave)', mobileLabel: 'วันลา', icon: 'leave' },
    { id: 'payroll', group: 'หลัก (Information Hierarchy)', label: 'เงินเดือนและสวัสดิการ (Payroll)', mobileLabel: 'เงินเดือน', icon: 'payroll' },
    { id: 'performance', group: 'หลัก (Information Hierarchy)', label: 'ประเมินผลปฏิบัติงาน (KPI)', mobileLabel: 'ประเมินผล', icon: 'performance' },
    { id: 'recruitment', group: 'บริหารองค์กรและการสื่อสาร', label: 'ตำแหน่งงานและรับสมัคร', mobileLabel: 'รับสมัคร', icon: 'recruitment' },
    { id: 'announcements', group: 'บริหารองค์กรและการสื่อสาร', label: 'ข่าวสารและประกาศองค์กร', mobileLabel: 'ประกาศ', icon: 'announcements' },
    { id: 'reports', group: 'บริหารองค์กรและการสื่อสาร', label: 'รายงานทรัพยากรมนุษย์', mobileLabel: 'รายงาน', icon: 'reports' }
  ];

  const VIEW_TITLES = {
    dashboard: 'ภาพรวมองค์กร (Role-based Dashboard)',
    employees: 'ระบบจัดเก็บประวัติและข้อมูลบุคลากร',
    profile: 'ข้อมูลโปรไฟล์บุคลากร (Employee Profile)',
    attendance: 'ระบบบันทึกเวลาเข้า–ออกงาน (Time Attendance)',
    leave: 'ระบบจัดการวันลาและการอนุมัติคำร้อง',
    payroll: 'ระบบจัดการเงินเดือนและสวัสดิการ',
    performance: 'ระบบประเมินผลการปฏิบัติงาน',
    recruitment: 'ระบบจัดการตำแหน่งงานและการรับสมัคร',
    announcements: 'ระบบแจ้งข่าวสารและประกาศภายในองค์กร',
    reports: 'ระบบรายงานข้อมูลทรัพยากรมนุษย์'
  };

  let clockTimer = null;

  function getRoleConfig() {
    return HRData.roles[state.currentRole];
  }

  function getCurrentUserEmployee() {
    const role = getRoleConfig();
    return HRData.employees.find((e) => e.id === role.userEmpId) || HRData.employees[0];
  }

  // Per-user manual attendance lookup for today (never auto-checked-in)
  function getTodayAttendanceForEmp(empId) {
    return HRData.attendanceLogs.find(
      (l) => l.empId === empId && l.date === TODAY_DATE_LABEL && l.checkIn !== '-'
    ) || null;
  }

  function formatCurrency(num) {
    return '฿' + Number(num).toLocaleString('th-TH');
  }

  function maskCurrency(num) {
    return state.securityUnlocked ? formatCurrency(num) : '฿ ••,•••';
  }

  function formatNationalIdPair(rawInput) {
    const digits = String(rawInput || '').replace(/\D/g, '');
    if (digits.length === 13) {
      const full = `${digits[0]}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits[12]}`;
      const masked = `${digits[0]}-${digits.slice(1, 5)}-•••••-${digits.slice(10, 12)}-${digits[12]}`;
      return { full, masked };
    }
    const clean = String(rawInput || '').trim() || '1-1000-00000-00-0';
    return {
      full: clean,
      masked: clean.length >= 10 ? clean.slice(0, 6) + '-•••••-' + clean.slice(-4) : '1-••••-•••••-••-•'
    };
  }

  function isApprovedResignation(emp) {
    if (!emp) return false;
    if (emp.resignationApproved || emp.status === 'ลาออก (อนุมัติแล้ว)') return true;
    return HRData.leaveRequests.some(
      (r) => r.empId === emp.id && (r.isResignation || r.leaveType.includes('ขอลาออก')) && r.status === 'อนุมัติแล้ว'
    );
  }

  function renderAvatarHtml(emp, className, styleStr, ariaLabel) {
    const bg = (emp && emp.avatarColor) || '#1B4D3E';
    const init = (emp && emp.initials) || 'พน';
    const label = ariaLabel || `รูปโปรไฟล์ ${emp ? emp.name : ''}`;
    if (emp && emp.avatarUrl) {
      return `<div class="${className}" style="background:${bg}; overflow:hidden; padding:0; ${styleStr || ''}"><img src="${emp.avatarUrl}" alt="${label}" style="width:100%; height:100%; object-fit:cover; display:block;" /></div>`;
    }
    return `<div class="${className}" style="background:${bg}; ${styleStr || ''}" role="img" aria-label="${label}">${init}</div>`;
  }

  function resizeImageFileToDataUrl(file, callback) {
    if (!file || !file.type.startsWith('image/')) {
      showToast('กรุณาเลือกไฟล์รูปภาพ (JPG, PNG, WEBP)', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const size = 220;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        callback(canvas.toDataURL('image/jpeg', 0.86));
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }


  function getPendingLeaveCount() {
    const role = getRoleConfig();
    return HRData.leaveRequests.filter((req) => {
      if (req.status !== 'รออนุมัติ') return false;
      if (role.id === 'manager') return req.department === role.department;
      if (role.id === 'employee') return req.empId === role.userEmpId;
      return true;
    }).length;
  }

  function getNewApplicantCount() {
    return (HRData.applicants || []).filter((a) => !a.stage || a.stage === 'สมัครใหม่').length;
  }

  let localSyncVersion = 0;
  let hasUnsyncedLocalChanges = false;
  let isSyncingNow = false;
  const LOCAL_STORAGE_KEY = 'smarthr_persisted_state_v1';
  const IDB_NAME = 'smarthr_persistent_db';
  const IDB_STORE = 'snapshots';
  const IDB_KEY = 'latest';
  const isHttpMode = window.location.protocol === 'http:' || window.location.protocol === 'https:';

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function ensureBenefitIds() {
    if (!Array.isArray(HRData.benefitsCatalog)) return;
    HRData.benefitsCatalog.forEach((b, idx) => {
      if (!b.id) b.id = 'BEN-' + String(idx + 1).padStart(3, '0');
    });
  }

  function mergeApplicantsLists(primaryList, secondaryList) {
    const result = [];
    const seen = new Set();
    const append = (list) => {
      if (!Array.isArray(list)) return;
      list.forEach((item) => {
        if (!item || !item.id || seen.has(item.id)) return;
        seen.add(item.id);
        result.push(item);
      });
    };
    append(primaryList);
    append(secondaryList);
    return result;
  }

  function extractSharedSnapshot() {
    ensureBenefitIds();
    return {
      orgStats: HRData.orgStats,
      employees: HRData.employees,
      attendanceLogs: HRData.attendanceLogs,
      leaveRequests: HRData.leaveRequests,
      benefitsCatalog: HRData.benefitsCatalog,
      jobPositions: HRData.jobPositions,
      applicants: HRData.applicants || [],
      announcements: HRData.announcements,
      notifications: HRData.notifications
    };
  }

  function applySharedSnapshot(snap, preserveLocalApplicants = false) {
    if (!snap) return;
    const prevApplicants = Array.isArray(HRData.applicants) ? HRData.applicants : [];
    if (snap.orgStats) HRData.orgStats = snap.orgStats;
    if (snap.employees) HRData.employees = snap.employees;
    if (snap.attendanceLogs) HRData.attendanceLogs = snap.attendanceLogs;
    if (snap.leaveRequests) HRData.leaveRequests = snap.leaveRequests;
    if (snap.benefitsCatalog) HRData.benefitsCatalog = snap.benefitsCatalog;
    if (snap.jobPositions) HRData.jobPositions = snap.jobPositions;
    if (Array.isArray(snap.applicants)) {
      HRData.applicants = preserveLocalApplicants
        ? mergeApplicantsLists(snap.applicants, prevApplicants)
        : snap.applicants;
    }
    if (snap.announcements) HRData.announcements = snap.announcements;
    if (snap.notifications) HRData.notifications = snap.notifications;
    ensureBenefitIds();
  }

  function openBackupDb() {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        reject(new Error('IndexedDB unavailable'));
        return;
      }
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function saveIndexedDbState(payload) {
    openBackupDb()
      .then((db) => {
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(payload, IDB_KEY);
      })
      .catch(() => {});
  }

  function loadIndexedDbState() {
    return openBackupDb()
      .then((db) => new Promise((resolve) => {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      }))
      .catch(() => null);
  }

  function saveLocalState() {
    const payload = {
      version: localSyncVersion,
      dirty: hasUnsyncedLocalChanges,
      data: extractSharedSnapshot()
    };
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {}
    saveIndexedDbState(payload);
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.data) {
        if (typeof parsed.version === 'number') {
          localSyncVersion = parsed.version;
        }
        hasUnsyncedLocalChanges = Boolean(parsed.dirty);
        applySharedSnapshot(parsed.data, false);
        return true;
      }
    } catch (_) {}
    return false;
  }

  function pushSharedState(initOnly = false) {
    if (!isHttpMode) return Promise.resolve(false);
    const body = JSON.stringify({
      initOnly,
      data: extractSharedSnapshot()
    });
    return fetch('/api/shared-state', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res && res.ok && typeof res.version === 'number') {
          localSyncVersion = Math.max(localSyncVersion, res.version);
          hasUnsyncedLocalChanges = false;
          if (res.data && Array.isArray(res.data.applicants)) {
            HRData.applicants = res.data.applicants;
          }
          saveLocalState();
          return true;
        }
        return false;
      })
      .catch(() => false);
  }

  function persistState() {
    hasUnsyncedLocalChanges = true;
    saveLocalState();
    pushSharedState(false);
  }

  function runCloudSync() {
    // Automatic persistence is handled by persistState() (localStorage + IndexedDB + server disk)
  }

  function syncFromServerNow(forceRender = true) {
    if (!isHttpMode || isSyncingNow) return Promise.resolve();
    isSyncingNow = true;
    return fetch('/api/shared-state', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (res && res.data) {
          const serverVer = typeof res.version === 'number' ? res.version : 0;
          const serverApps = Array.isArray(res.data.applicants) ? res.data.applicants : [];
          const localApps = Array.isArray(HRData.applicants) ? HRData.applicants : [];

          if (hasUnsyncedLocalChanges) {
            // Merge any newly submitted applicants from server before pushing our unsynced edits
            HRData.applicants = mergeApplicantsLists(localApps, serverApps);
            saveLocalState();
            return pushSharedState(false).then(() => {
              if (forceRender && state.isAuthenticated) {
                renderShell();
                renderMainView();
              }
            });
          }

          const hasApplicantDiff =
            serverApps.length !== localApps.length ||
            (serverApps[0]?.id || '') !== (localApps[0]?.id || '') ||
            (serverApps[0]?.stage || '') !== (localApps[0]?.stage || '');

          if (serverVer > localSyncVersion || localSyncVersion === 0 || hasApplicantDiff) {
            localSyncVersion = Math.max(localSyncVersion, serverVer);
            applySharedSnapshot(res.data, false);
            saveLocalState();
            if (forceRender && state.isAuthenticated) {
              renderShell();
              renderMainView();
            }
          }
        } else {
          return pushSharedState(!hasUnsyncedLocalChanges);
        }
      })
      .catch(() => {})
      .finally(() => {
        isSyncingNow = false;
      });
  }

  async function initLanSync() {
    // Restore from IndexedDB backup if localStorage was empty or older
    const idbBackup = await loadIndexedDbState();
    if (idbBackup && idbBackup.data) {
      const idbVer = typeof idbBackup.version === 'number' ? idbBackup.version : 0;
      const idbAppsCount = Array.isArray(idbBackup.data.applicants) ? idbBackup.data.applicants.length : 0;
      const localAppsCount = Array.isArray(HRData.applicants) ? HRData.applicants.length : 0;
      if (idbVer > localSyncVersion || (localSyncVersion === 0 && idbAppsCount > localAppsCount)) {
        localSyncVersion = idbVer;
        hasUnsyncedLocalChanges = Boolean(idbBackup.dirty);
        applySharedSnapshot(idbBackup.data, true);
        saveLocalState();
        if (state.isAuthenticated) {
          renderShell();
          renderMainView();
        }
      }
    }

    // Instant cross-tab synchronization when another tab submits an application or edits data
    window.addEventListener('storage', (ev) => {
      if (ev.key !== LOCAL_STORAGE_KEY || !ev.newValue) return;
      try {
        const parsed = JSON.parse(ev.newValue);
        if (parsed && parsed.data) {
          if (typeof parsed.version === 'number') {
            localSyncVersion = Math.max(localSyncVersion, parsed.version);
          }
          applySharedSnapshot(parsed.data, false);
          if (state.isAuthenticated) {
            renderShell();
            renderMainView();
          }
        }
      } catch (_) {}
    });

    if (!isHttpMode) return;
    await syncFromServerNow(true);

    setInterval(() => {
      const modalOpen = !document.getElementById('modal-backdrop').classList.contains('hidden');
      const activeTag = document.activeElement ? document.activeElement.tagName : '';
      if (modalOpen || ['INPUT', 'TEXTAREA', 'SELECT'].includes(activeTag)) return;
      syncFromServerNow(true);
    }, 3000);
  }

  function showToast(message, type = 'success') {
    const container = document.getElementById('toast-container');
    if (!container) return;
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.innerHTML = `${Icons.check}<span>${message}</span>`;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      setTimeout(() => el.remove(), 260);
    }, 3400);
  }

  /* ==========================================================================
     Navigation & Shell Rendering
     ========================================================================== */
  function renderShell() {
    const role = getRoleConfig();

    // Update Role Summary Card in Sidebar (Clickable to view/edit own profile)
    const meEmp = getCurrentUserEmployee();
    const roleSummary = document.getElementById('sidebar-role-summary');
    roleSummary.style.cursor = 'pointer';
    roleSummary.title = 'คลิกเพื่อดูและแก้ไขโปรไฟล์ส่วนตัวของฉัน';
    roleSummary.dataset.nav = 'profile';
    roleSummary.innerHTML = `
      ${renderAvatarHtml(meEmp, 'role-avatar', `background:${role.avatarBg};`, `รูปโปรไฟล์ ${role.name}`)}
      <div class="role-meta">
        <strong>${role.name}</strong>
        <span>${role.roleLabel}</span>
      </div>
    `;

    // Breadcrumbs
    document.getElementById('breadcrumb-role').textContent = role.roleLabel;
    document.getElementById('breadcrumb-page').textContent = VIEW_TITLES[state.currentView] || 'Dashboard';

    // Sidebar Navigation grouped cleanly
    const allowed = NAV_ITEMS.filter((item) => role.allowedNav.includes(item.id));
    const groups = {};
    allowed.forEach((item) => {
      if (!groups[item.group]) groups[item.group] = [];
      groups[item.group].push(item);
    });

    const pendingLeaves = getPendingLeaveCount();
    const newApplicants = getNewApplicantCount();
    let navHtml = '';
    Object.keys(groups).forEach((gName) => {
      navHtml += `<div class="nav-group-label">${gName}</div>`;
      groups[gName].forEach((item) => {
        const viewingOwnProfile = state.currentView === 'profile' && state.selectedEmpId === role.userEmpId;
        const viewingOtherProfile = state.currentView === 'profile' && state.selectedEmpId !== role.userEmpId;
        const isActive = (item.id === 'profile' && viewingOwnProfile)
          || (item.id === 'employees' && (state.currentView === 'employees' || viewingOtherProfile))
          || (item.id !== 'profile' && item.id !== 'employees' && state.currentView === item.id);
        let badgeHtml = '';
        if (item.id === 'leave' && pendingLeaves > 0) {
          badgeHtml = `<span class="nav-item-badge" aria-label="${pendingLeaves} รายการรออนุมัติ">${pendingLeaves}</span>`;
        } else if (item.id === 'recruitment' && newApplicants > 0 && ['hr', 'executive', 'manager'].includes(state.currentRole)) {
          badgeHtml = `<span class="nav-item-badge" aria-label="${newApplicants} ผู้สมัครใหม่">${newApplicants}</span>`;
        } else if (item.id === 'payroll' && !state.securityUnlocked) {
          badgeHtml = `<span class="nav-item-badge" title="เข้ารหัสความปลอดภัย">PIN</span>`;
        }
        navHtml += `
          <button type="button" class="nav-item ${isActive ? 'active' : ''}" data-nav="${item.id}" ${isActive ? 'aria-current="page"' : ''}>
            ${Icons[item.icon] || ''}
            <span>${item.label}</span>
            ${badgeHtml}
          </button>
        `;
      });
    });
    document.getElementById('sidebar-nav').innerHTML = navHtml;

    // Mobile Bottom Navigation (5 essential Employee Self-Service & Core shortcuts)
    const primaryMobileIds = state.currentRole === 'employee'
      ? ['dashboard', 'profile', 'attendance', 'leave', 'payroll']
      : ['dashboard', 'employees', 'attendance', 'leave', 'payroll'];

    const mobileHtml = primaryMobileIds.map((id) => {
      const item = NAV_ITEMS.find((n) => n.id === id);
      const isActive = state.currentView === id;
      return `
        <button type="button" class="mobile-nav-btn ${isActive ? 'active' : ''}" data-nav="${id}" ${isActive ? 'aria-current="page"' : ''}>
          ${Icons[item.icon] || ''}
          <span>${item.mobileLabel}</span>
        </button>
      `;
    }).join('');
    document.getElementById('mobile-bottom-nav').innerHTML = mobileHtml;

    renderNotifications();
  }

  function navigateTo(viewId, empId) {
    const role = getRoleConfig();
    if (viewId !== 'profile' && !role.allowedNav.includes(viewId)) {
      showToast('จำกัดสิทธิ์การเข้าถึงตามบทบาทผู้ใช้งาน (RBAC)', 'warning');
      return;
    }
    if (empId) {
      state.selectedEmpId = empId;
    } else if (viewId === 'profile') {
      state.selectedEmpId = role.userEmpId;
    }
    state.currentView = viewId;
    closeMobileSidebar();
    renderShell();
    renderMainView();
    if (viewId === 'recruitment' || viewId === 'dashboard') {
      syncFromServerNow(true);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ==========================================================================
     Notification Center
     ========================================================================== */
  function renderNotifications() {
    const unreadCount = HRData.notifications.filter((n) => n.unread).length;
    const badge = document.getElementById('notif-count');
    badge.textContent = unreadCount;
    badge.classList.toggle('hidden', unreadCount === 0);

    const listEl = document.getElementById('notif-list');
    const items = HRData.notifications.filter((n) => state.notifFilter === 'all' || n.category === state.notifFilter);

    if (items.length === 0) {
      listEl.innerHTML = `<div style="padding:24px; text-align:center; color:#475569; font-size:13.5px;">ไม่มีรายการแจ้งเตือนในหมวดหมู่นี้</div>`;
      return;
    }

    listEl.innerHTML = items.map((n) => `
      <button type="button" class="notif-item ${n.unread ? 'unread' : ''}" data-notif-id="${n.id}" data-target-view="${n.targetView}">
        <span class="badge-dot" style="margin-top:6px; width:7px; height:7px; border-radius:50%; flex-shrink:0; background:${n.unread ? '#1B4D3E' : '#CBC7BC'};"></span>
        <span>
          <span class="notif-item-title">${n.title}</span>
          <span class="notif-item-desc">${n.desc}</span>
          <span class="notif-item-time">${n.time}</span>
        </span>
      </button>
    `).join('');
  }

  /* ==========================================================================
     View Router
     ========================================================================== */
  function renderMainView() {
    if (clockTimer) {
      clearInterval(clockTimer);
      clockTimer = null;
    }

    const main = document.getElementById('main-content');
    switch (state.currentView) {
      case 'dashboard':
        main.innerHTML = renderDashboardView();
        startLiveClock();
        break;
      case 'employees':
        main.innerHTML = renderEmployeesView();
        break;
      case 'profile':
        main.innerHTML = renderEmployeeProfileView();
        break;
      case 'attendance':
        main.innerHTML = renderAttendanceView();
        startLiveClock();
        break;
      case 'leave':
        main.innerHTML = renderLeaveView();
        break;
      case 'payroll':
        main.innerHTML = renderPayrollView();
        break;
      case 'performance':
        main.innerHTML = renderPerformanceView();
        break;
      case 'recruitment':
        main.innerHTML = renderRecruitmentView();
        break;
      case 'announcements':
        main.innerHTML = renderAnnouncementsView();
        break;
      case 'reports':
        main.innerHTML = renderReportsView();
        break;
      default:
        main.innerHTML = renderDashboardView();
    }
  }

  /* ==========================================================================
     1. ROLE-BASED DASHBOARD
     Requirement: แสดงจำนวนพนักงานทั้งหมด, มาปฏิบัติงาน, การลา, ตำแหน่งงานว่าง
     + ปรับเนื้อหาตามบทบาท 4 กลุ่ม (ผู้บริหาร / HR / หัวหน้างาน / พนักงาน)
     ========================================================================== */
  function renderDashboardView() {
    const role = getRoleConfig();
    const me = getCurrentUserEmployee();
    const stats = HRData.orgStats;
    const totalOpenJobs = HRData.jobPositions.reduce((acc, j) => acc + j.headcount, 0);
    const totalApplicants = HRData.jobPositions.reduce((acc, j) => acc + j.applicants, 0);
    const onlineApplicants = HRData.applicants || [];
    const newOnlineApplicants = getNewApplicantCount();
    const pendingLeaves = HRData.leaveRequests.filter((l) => l.status === 'รออนุมัติ');
    const canViewRecruitment = role.allowedNav.includes('recruitment');

    const roleContextBanner = {
      executive: 'มุมมองผู้บริหารระดับสูง: ภาพรวมอัตรากำลังคน ดัชนีการมาทำงาน งบประมาณเงินเดือนรวม และแนวโน้มประสิทธิภาพองค์กร',
      hr: 'มุมมองฝ่ายทรัพยากรมนุษย์ (HR): จัดการข้อมูลพนักงาน ตรวจสอบการลงเวลา อนุมัติใบลา บริหารเงินเดือน และสรรหาบุคลากร',
      manager: `มุมมองหัวหน้างาน (${role.department}): ติดตามสถานะทีมงาน อนุมัติคำร้องขอลาของสมาชิกในทีม และประเมินผล KPI`,
      employee: `มุมมองพนักงาน Self-Service (${me.name}): ลงเวลาเข้า–ออกงาน ตรวจสอบสิทธิ์วันลา ดูสลิปเงินเดือน และข่าวสารองค์กรผ่านคอมพิวเตอร์หรือมือถือ`
    }[role.id];

    // 4 Mandatory Top KPI Cards (Information Hierarchy Level 1)
    const kpiRow = `
      <div class="grid-12" style="margin-bottom: 22px;">
        <div class="col-3">
          <div class="kpi-card">
            <div>
              <span class="kpi-label">จำนวนพนักงานทั้งหมด</span>
              <div class="kpi-value">${stats.totalEmployees} <small style="font-size:15px;font-weight:600;color:#475569;">คน</small></div>
              <span class="kpi-trend up">▲ +6 คนในไตรมาสนี้ (6 แผนก)</span>
            </div>
            <div class="kpi-icon blue">${Icons.employees}</div>
          </div>
        </div>
        <div class="col-3">
          <div class="kpi-card">
            <div>
              <span class="kpi-label">มาปฏิบัติงานวันนี้</span>
              <div class="kpi-value">${stats.presentToday} <small style="font-size:15px;font-weight:600;color:#475569;">คน</small></div>
              <span class="kpi-trend up">92.3% (ออฟฟิศ 187 • WFH ${stats.wfhToday})</span>
            </div>
            <div class="kpi-icon green">${Icons.attendance}</div>
          </div>
        </div>
        <div class="col-3">
          <div class="kpi-card">
            <div>
              <span class="kpi-label">การลาวันนี้ / รออนุมัติ</span>
              <div class="kpi-value">${stats.onLeaveToday} <small style="font-size:15px;font-weight:600;color:#475569;">คน</small></div>
              <span class="kpi-trend warn">● คำร้องรออนุมัติ ${pendingLeaves.length} รายการ</span>
            </div>
            <div class="kpi-icon amber">${Icons.leave}</div>
          </div>
        </div>
        <div class="col-3">
          <div class="kpi-card" ${canViewRecruitment ? 'data-goto="recruitment" style="cursor:pointer;" title="คลิกเพื่อดูรายชื่อผู้สมัครงานทั้งหมด"' : ''}>
            <div>
              <span class="kpi-label">ตำแหน่งงานว่างที่เปิดรับ</span>
              <div class="kpi-value">${totalOpenJobs} <small style="font-size:15px;font-weight:600;color:#475569;">อัตรา</small></div>
              <span class="kpi-trend ${newOnlineApplicants > 0 ? 'up' : 'neutral'}">สมัครออนไลน์ ${onlineApplicants.length} คน${newOnlineApplicants > 0 ? ` (ใหม่ ${newOnlineApplicants})` : ''} • สะสม ${totalApplicants} คน</span>
            </div>
            <div class="kpi-icon purple">${Icons.recruitment}</div>
          </div>
        </div>
      </div>
    `;

    // Role-specific middle section
    let roleSection = '';

    if (role.id === 'employee') {
      const netPay = me.baseSalary + me.allowance + me.otPay - me.socialSecurity - me.pvdDeduction - me.taxDeduction;
      const myTodayLog = getTodayAttendanceForEmp(me.id);
      const isCheckedIn = Boolean(myTodayLog);
      const isCheckedOut = Boolean(myTodayLog && myTodayLog.checkOut !== '-');
      const statusText = !isCheckedIn
        ? 'ยังไม่ได้ลงเวลาเข้างานวันนี้ (กรุณากดปุ่มลงเวลา)'
        : (isCheckedOut ? `ลงเวลาครบแล้ว (เข้า ${myTodayLog.checkIn} • ออก ${myTodayLog.checkOut})` : `เข้างานแล้วเมื่อ ${myTodayLog.checkIn} น. (${myTodayLog.mode})`);

      roleSection = `
        <div class="grid-12" style="margin-bottom:22px;">
          <div class="col-7">
            <div class="clock-banner">
              <div>
                <span class="badge ${isCheckedIn ? 'badge-success' : 'badge-warning'}" style="margin-bottom:8px;">
                  ${isCheckedIn ? '● บันทึกเวลาทำงานแล้ว' : '● รอกดลงเวลาเข้างานด้วยตนเอง'}
                </span>
                <div class="live-time-display" id="live-clock-text">09:00:00</div>
                <p style="margin:4px 0 0; color:var(--text-secondary); font-size:13.5px;">วันจันทร์ที่ 28 ธันวาคม 2569 • สถานะของฉัน: <strong>${statusText}</strong></p>
              </div>
              <div style="display:flex; flex-direction:column; gap:8px; min-width:225px;">
                <input type="text" id="work-mode-select" class="form-control" style="min-height:38px; padding:6px 10px; font-size:13px;" value="${state.selectedWorkMode}" placeholder="ระบุรูปแบบปฏิบัติงาน..." aria-label="ระบุรูปแบบสถานที่ปฏิบัติงาน" ${isCheckedIn ? 'disabled' : ''} />
                <button type="button" class="btn ${isCheckedIn && !isCheckedOut ? 'btn-danger' : 'btn-success'}" data-action="quick-clock" ${isCheckedOut ? 'disabled style="opacity:0.6;cursor:not-allowed;"' : ''}>
                  ${Icons.attendance}
                  <span>${isCheckedOut ? 'ลงเวลาเข้า–ออกงานครบแล้ว' : (isCheckedIn ? 'กดลงเวลาออกงาน (Check-Out)' : 'กดลงเวลาเข้างาน (Check-In)')}</span>
                </button>
                <button type="button" class="btn btn-outline btn-sm" data-goto="leave">
                  ${Icons.plus} ยื่นใบลาออนไลน์
                </button>
              </div>
            </div>

            <div class="card" style="margin-top:20px;">
              <div class="card-header">
                <div>
                  <h2 class="card-title">สิทธิ์วันลาคงเหลือของฉัน (${me.name})</h2>
                  <p class="card-subtitle">ตรวจสอบโควตาวันลาและสถานะคำร้องล่าสุดได้ทันทีผ่านมือถือ</p>
                </div>
                <button type="button" class="btn btn-primary btn-sm" data-goto="leave">ดูประวัติการลา</button>
              </div>
              <div class="grid-12">
                ${renderQuotaMiniCard('ลาพักร้อน', me.leaveQuota.annual, '#1B4D3E')}
                ${renderQuotaMiniCard('ลาป่วย', me.leaveQuota.sick, '#4B7F6C')}
                ${renderQuotaMiniCard('ลากิจธุระ', me.leaveQuota.personal, '#B45B1E')}
              </div>
            </div>
          </div>

          <div class="col-5">
            <div class="card" style="margin-bottom:20px;">
              <div class="card-header">
                <div>
                  <h2 class="card-title">ข้อมูลเงินเดือนล่าสุด (งวด ธ.ค. 2569)</h2>
                  <p class="card-subtitle">ระบบปกป้องข้อมูลส่วนบุคคลด้วยรหัส PIN</p>
                </div>
                <span class="badge ${state.securityUnlocked ? 'badge-success' : 'badge-warning'}">${state.securityUnlocked ? 'ปลดล็อกแล้ว' : 'ล็อกความปลอดภัย'}</span>
              </div>
              <div style="background:var(--bg-subtle); padding:16px; border-radius:12px; display:flex; align-items:center; justify-content:space-between; margin-bottom:14px;">
                <div>
                  <span style="font-size:12.5px; color:var(--text-muted);">เงินได้สุทธิ (Net Salary)</span>
                  <div style="font-size:26px; font-weight:700; color:var(--text-primary);">${maskCurrency(netPay)}</div>
                </div>
                <button type="button" class="btn ${state.securityUnlocked ? 'btn-outline' : 'btn-primary'} btn-sm" data-action="toggle-security-pin">
                  ${state.securityUnlocked ? Icons.lock + ' ล็อกข้อมูล' : Icons.unlock + ' ดูด้วยรหัส PIN'}
                </button>
              </div>
              <div style="display:flex; justify-content:space-between; font-size:13px; color:var(--text-secondary);">
                <span>ผลการประเมิน KPI ล่าสุด: <strong>${me.kpiScore}/100 (เกรด ${me.grade})</strong></span>
                <button type="button" class="text-btn" data-goto="profile">ดูโปรไฟล์เต็ม →</button>
              </div>
            </div>

            ${renderAnnouncementsCompactCard()}
          </div>
        </div>
      `;
    } else if (role.id === 'executive') {
      roleSection = `
        <div class="grid-12" style="margin-bottom:22px;">
          <div class="col-7">
            <div class="card">
              <div class="card-header">
                <div>
                  <h2 class="card-title">โครงสร้างกำลังคนและงบประมาณเงินเดือนแยกตามแผนก</h2>
                  <p class="card-subtitle">ข้อมูลสรุประดับผู้บริหาร (Executive Workforce & Payroll Cost Overview)</p>
                </div>
                <button type="button" class="btn btn-outline btn-sm" data-goto="reports">${Icons.reports} รายงานเชิงลึก</button>
              </div>
              <div class="table-responsive">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>แผนก / หน่วยงาน</th>
                      <th>จำนวนพนักงาน</th>
                      <th>มาทำงานวันนี้</th>
                      <th>งบเงินเดือน/เดือน</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${stats.departments.map((d) => `
                      <tr>
                        <td><strong style="color:var(--text-primary);">${d.name}</strong></td>
                        <td>${d.count} คน</td>
                        <td><span class="badge badge-success">${d.present}/${d.count} คน</span></td>
                        <td><strong>${formatCurrency(d.budget)}</strong></td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <div class="col-5">
            <div class="card" style="margin-bottom:20px;">
              <div class="card-header">
                <div>
                  <h2 class="card-title">สัดส่วนสถานะการปฏิบัติงานวันนี้</h2>
                  <p class="card-subtitle">อัตราการคงอยู่พนักงาน (Retention Rate) ${stats.retentionRate}%</p>
                </div>
              </div>
              ${HRCharts.renderDonutChart([
                { label: 'ปฏิบัติงานที่สำนักงาน', value: 187, color: '#1B4D3E' },
                { label: 'Work From Home', value: 42, color: '#5F8D7E' },
                { label: 'ลางานตามสิทธิ์', value: 14, color: '#C27838' },
                { label: 'สาย / รอตรวจสอบ', value: 5, color: '#9B2C2C' }
              ], '92.3%', 'อัตราพร้อมทำงาน')}
            </div>
            ${renderAnnouncementsCompactCard()}
          </div>
        </div>
      `;
    } else {
      // HR Admin & Department Manager Dashboard
      const relevantLeaves = pendingLeaves.filter((l) => role.id === 'hr' || l.department === role.department);
      roleSection = `
        <div class="grid-12" style="margin-bottom:22px;">
          <div class="col-7">
            <div class="card" style="margin-bottom:20px;">
              <div class="card-header">
                <div>
                  <h2 class="card-title">สถิติการเข้าปฏิบัติงานรายสัปดาห์ (Attendance & Hybrid Trend)</h2>
                  <p class="card-subtitle">เปรียบเทียบสัดส่วนพนักงานเข้าสำนักงาน, Work From Home และการลา</p>
                </div>
                <button type="button" class="btn btn-outline btn-sm" data-goto="attendance">ดูเวลาเข้างาน</button>
              </div>
              ${HRCharts.renderWeeklyAttendanceChart()}
            </div>

            <div class="card">
              <div class="card-header">
                <div>
                  <h2 class="card-title">รายการคำร้องขอลางานที่รออนุมัติ (${relevantLeaves.length} รายการ)</h2>
                  <p class="card-subtitle">รองรับการอนุมัติคำร้องออนไลน์ทันทีตามขั้นตอน Approval Workflow</p>
                </div>
                <button type="button" class="btn btn-outline btn-sm" data-goto="leave">จัดการคำร้องทั้งหมด</button>
              </div>
              ${relevantLeaves.length === 0 ? `<p style="color:var(--text-muted);font-size:14px;">ไม่มีคำร้องค้างอนุมัติในขณะนี้</p>` : relevantLeaves.map((req) => `
                <div style="padding:14px; border:1px solid var(--border); border-radius:12px; margin-bottom:10px; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap;">
                  <div>
                    <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                      <strong>${req.empName}</strong>
                      <span class="badge ${req.isResignation || req.leaveType.includes('ขอลาออก') ? 'badge-danger' : 'badge-info'}">${req.leaveType}</span>
                      <span class="badge badge-warning">${req.isResignation || req.leaveType.includes('ขอลาออก') ? req.dateDisplay : `${req.days} วัน (${req.dateDisplay})`}</span>
                    </div>
                    <p style="margin:4px 0 0; font-size:13px; color:var(--text-secondary);">เหตุผล: ${req.reason}</p>
                  </div>
                  <div style="display:flex; gap:8px;">
                    <button type="button" class="btn btn-success btn-sm" data-approve-leave="${req.id}">${Icons.check} อนุมัติ</button>
                    <button type="button" class="btn btn-outline btn-sm" style="color:var(--danger);border-color:#fda4af;" data-reject-leave="${req.id}">${Icons.x} ไม่อนุมัติ</button>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <div class="col-5">
            ${role.id === 'hr' ? `
              <div class="card" style="margin-bottom:20px;">
                <div class="card-header">
                  <div>
                    <h2 class="card-title">ผู้สมัครงานออนไลน์ล่าสุด (${onlineApplicants.length} คน)</h2>
                    <p class="card-subtitle">ใบสมัครใหม่จากเมนูสมัครงานหน้าเข้าสู่ระบบ</p>
                  </div>
                  <button type="button" class="text-btn" data-goto="recruitment">จัดการทั้งหมด →</button>
                </div>
                ${onlineApplicants.length === 0 ? `<p style="color:var(--text-muted); font-size:13.5px; margin:0;">ยังไม่มีใบสมัครออนไลน์ในขณะนี้</p>` : onlineApplicants.slice(0, 4).map((app) => `
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 0; border-bottom:1px solid var(--border);">
                    <div style="min-width:0;">
                      <strong style="font-size:14px; display:block;">${escapeHtml(app.fullName)}</strong>
                      <span style="font-size:12px; color:var(--text-muted); display:block;">${escapeHtml(app.jobTitle)} • ${escapeHtml(app.phone || '')}</span>
                    </div>
                    <span class="badge badge-${app.stageType || 'info'}">${escapeHtml(app.stage || 'สมัครใหม่')}</span>
                  </div>
                `).join('')}
              </div>
            ` : ''}
            <div class="card" style="margin-bottom:20px;">
              <div class="card-header">
                <div>
                  <h2 class="card-title">บุคลากรในระบบ (${role.id === 'manager' ? role.department : 'ล่าสุด'})</h2>
                  <p class="card-subtitle">คลิกเพื่อเปิดหน้า Employee Profile</p>
                </div>
                <button type="button" class="text-btn" data-goto="employees">ดูทั้งหมด →</button>
              </div>
              ${HRData.employees
                .filter((e) => role.id !== 'manager' || e.department === role.department)
                .slice(0, 4)
                .map((e) => `
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; padding:10px 0; border-bottom:1px solid var(--border);">
                    <div style="display:flex; align-items:center; gap:11px;">
                      ${renderAvatarHtml(e, 'role-avatar', 'width:38px; height:38px; font-size:13px;')}
                      <div>
                        <strong style="font-size:14px; display:block;">${e.name}</strong>
                        <span style="font-size:12px; color:var(--text-muted);">${e.position}</span>
                      </div>
                    </div>
                    <button type="button" class="btn btn-ghost btn-sm" data-open-profile="${e.id}">โปรไฟล์</button>
                  </div>
                `).join('')}
            </div>
            ${renderAnnouncementsCompactCard()}
          </div>
        </div>
      `;
    }

    return `
      <section aria-labelledby="dash-heading">
        <div class="page-header">
          <div>
            <h1 id="dash-heading">สวัสดี, ${role.name}</h1>
            <p>${roleContextBanner}</p>
          </div>
          <div class="page-actions">
            ${role.permissions.canManageEmployees ? `<button type="button" class="btn btn-primary" data-action="open-add-employee">${Icons.plus} เพิ่มพนักงานใหม่</button>` : ''}
            <button type="button" class="btn btn-outline" data-goto="leave">${Icons.leave} ยื่นใบลา / อนุมัติ (${pendingLeaves.length})</button>
          </div>
        </div>

        ${kpiRow}
        ${roleSection}
      </section>
    `;
  }

  function renderQuotaMiniCard(title, quota, color) {
    const remaining = quota.total - quota.used;
    const pct = Math.round((remaining / quota.total) * 100);
    return `
      <div class="col-4">
        <div style="border:1px solid var(--border); border-radius:12px; padding:14px;">
          <span style="font-size:13px; color:var(--text-muted); font-weight:600;">${title}</span>
          <div style="font-size:22px; font-weight:700; margin:4px 0 8px; color:var(--text-primary);">เหลือ ${remaining} <small style="font-size:13px;color:var(--text-muted);">/ ${quota.total} วัน</small></div>
          <div class="progress-track"><div class="progress-fill" style="width:${pct}%; background:${color};"></div></div>
        </div>
      </div>
    `;
  }

  function renderAnnouncementsCompactCard() {
    return `
      <div class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">ประกาศและข่าวสารภายในองค์กร</h2>
            <p class="card-subtitle">อัปเดตนโยบายและกิจกรรมล่าสุด</p>
          </div>
          <button type="button" class="text-btn" data-goto="announcements">ทั้งหมด →</button>
        </div>
        ${HRData.announcements.slice(0, 3).map((a) => `
          <div style="padding:11px 0; border-bottom:1px solid var(--border);">
            <div style="display:flex; align-items:center; gap:8px; margin-bottom:4px;">
              <span class="badge badge-${a.badgeType}">${a.category}</span>
              <span style="font-size:12px; color:var(--text-muted);">${a.date}</span>
            </div>
            <strong style="font-size:13.8px; color:var(--text-primary); display:block;">${a.title}</strong>
          </div>
        `).join('')}
      </div>
    `;
  }

  /* ==========================================================================
     2. EMPLOYEE DIRECTORY (Card Layout: รูปภาพ, ชื่อ, ตำแหน่ง, แผนก, สถานะ)
     ========================================================================== */
  function renderEmployeesView() {
    const role = getRoleConfig();
    const depts = ['all', ...new Set(HRData.employees.map((e) => e.department))];
    const statuses = ['all', 'ปฏิบัติงานปกติ', 'Work From Home', 'ลางานวันนี้', 'ทดลองงาน', 'ลาออก (อนุมัติแล้ว)'];

    const filtered = HRData.employees.filter((e) => {
      if (role.id === 'manager' && state.empDeptFilter === 'all' && false) {
        // Manager can view directory, with own team highlighted
      }
      const q = state.empSearch.trim().toLowerCase();
      const matchSearch = !q || e.name.toLowerCase().includes(q) || e.position.toLowerCase().includes(q) || e.id.toLowerCase().includes(q) || e.department.toLowerCase().includes(q);
      const matchDept = state.empDeptFilter === 'all' || e.department === state.empDeptFilter;
      const matchStatus = state.empStatusFilter === 'all' || e.status === state.empStatusFilter;
      return matchSearch && matchDept && matchStatus;
    });

    return `
      <section aria-labelledby="emp-heading">
        <div class="page-header">
          <div>
            <h1 id="emp-heading">ระบบจัดเก็บประวัติพนักงานและข้อมูลบุคลากร</h1>
            <p>แสดงข้อมูลในรูปแบบ Employee Card Layout (รูปภาพ, ชื่อ-นามสกุล, ตำแหน่ง, แผนก และสถานะการทำงาน)</p>
          </div>
          <div class="page-actions">
            ${role.permissions.canManageEmployees ? `<button type="button" class="btn btn-primary" data-action="open-add-employee">${Icons.plus} เพิ่มประวัติพนักงานใหม่</button>` : ''}
          </div>
        </div>

        <div class="filter-bar" role="search" aria-label="ค้นหาและกรองข้อมูลพนักงาน">
          <div class="search-input-wrap">
            ${Icons.search}
            <input type="search" id="emp-search-input" class="form-control" placeholder="ค้นหาชื่อพนักงาน, รหัส EMP, ตำแหน่ง หรือแผนก..." value="${state.empSearch}" aria-label="ค้นหาพนักงาน" />
          </div>
          <div>
            <label for="emp-dept-filter" class="sr-only">กรองตามแผนก</label>
            <select id="emp-dept-filter" class="form-control" aria-label="กรองตามแผนก">
              ${depts.map((d) => `<option value="${d}" ${state.empDeptFilter === d ? 'selected' : ''}>${d === 'all' ? 'ทุกแผนก (ทั้งหมด)' : d}</option>`).join('')}
            </select>
          </div>
          <div>
            <select id="emp-status-filter" class="form-control" aria-label="กรองตามสถานะการทำงาน">
              ${statuses.map((s) => `<option value="${s}" ${state.empStatusFilter === s ? 'selected' : ''}>${s === 'all' ? 'ทุกสถานะการทำงาน' : s}</option>`).join('')}
            </select>
          </div>
        </div>

        <div class="employee-cards-grid">
          ${filtered.map((emp) => `
            <article class="emp-card" aria-label="การ์ดข้อมูลพนักงาน ${emp.name}">
              <div class="emp-card-top">
                ${renderAvatarHtml(emp, 'emp-avatar', '')}
                <div class="emp-identity">
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:6px;">
                    <span style="font-size:12px; font-weight:700; color:var(--primary);">${emp.id}</span>
                    <span class="badge badge-${emp.statusType}"><span class="badge-dot"></span>${emp.status}</span>
                  </div>
                  <h2 class="emp-name" style="margin-top:3px;">คุณ${emp.name}</h2>
                  <p class="emp-position">${emp.position}</p>
                </div>
              </div>

              <div class="emp-meta-box">
                <div class="emp-meta-item">
                  <span>สังกัดแผนก</span>
                  <strong>${emp.department}</strong>
                </div>
                <div class="emp-meta-item">
                  <span>รูปแบบปฏิบัติงาน</span>
                  <strong>${emp.workMode}</strong>
                </div>
              </div>

              <div class="emp-card-footer">
                <span style="font-size:12px; color:var(--text-muted);">โทร: ${emp.phone}</span>
                <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                  ${role.permissions.canManageEmployees ? `
                    <button type="button" class="btn btn-ghost btn-sm" style="border-color:var(--border);" data-edit-emp="${emp.id}" title="แก้ไขข้อมูลพนักงาน">${Icons.edit} แก้ไข</button>
                  ` : ''}
                  ${role.permissions.canManageEmployees && isApprovedResignation(emp) && emp.id !== role.userEmpId ? `
                    <button type="button" class="btn btn-danger btn-sm" data-delete-emp="${emp.id}" title="ลบรายชื่อพนักงานที่อนุมัติลาออกแล้ว">${Icons.trash} ลบรายชื่อ</button>
                  ` : ''}
                  <button type="button" class="btn btn-outline btn-sm" data-open-profile="${emp.id}">โปรไฟล์ →</button>
                </div>
              </div>
            </article>
          `).join('')}
        </div>
      </section>
    `;
  }

  /* ==========================================================================
     2B. EMPLOYEE PROFILE PAGE (Detailed Multi-Tab Profile with RBAC & PDPA)
     ========================================================================== */
  function renderEmployeeProfileView() {
    const role = getRoleConfig();
    const emp = HRData.employees.find((e) => e.id === state.selectedEmpId) || getCurrentUserEmployee();
    const isSelf = emp.id === role.userEmpId;
    const canSeeSensitive = isSelf || role.id === 'hr';
    const netPay = emp.baseSalary + emp.allowance + emp.otPay - emp.socialSecurity - emp.pvdDeduction - emp.taxDeduction;

    let tabContent = '';
    if (state.profileTab === 'personal') {
      tabContent = `
        <div class="grid-12">
          <div class="col-6">
            <div class="card">
              <h2 class="card-title" style="margin-bottom:14px;">ข้อมูลส่วนบุคคลและการติดต่อ</h2>
              <div style="display:grid; gap:12px; font-size:14px;">
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">ชื่อ–นามสกุล</span><strong>คุณ${emp.name}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">รหัสพนักงาน</span><strong>${emp.id}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">อีเมลบริษัท</span><strong>${emp.email}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">เบอร์โทรศัพท์มือถือ</span><strong>${emp.phone}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">วุฒิการศึกษา</span><strong>${emp.education}</strong></div>
                <div style="display:flex; justify-content:space-between;"><span style="color:var(--text-muted);">เลขประจำตัวประชาชน (PDPA)</span><strong>${canSeeSensitive && state.securityUnlocked ? (emp.nationalId || emp.nationalIdMasked) : emp.nationalIdMasked}</strong></div>
              </div>
            </div>
          </div>
          <div class="col-6">
            <div class="card">
              <h2 class="card-title" style="margin-bottom:14px;">ข้อมูลการจ้างงานและสังกัด</h2>
              <div style="display:grid; gap:12px; font-size:14px;">
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">ตำแหน่งปัจจุบัน</span><strong>${emp.position}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">แผนก</span><strong>${emp.department}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">ประเภทการจ้าง</span><strong>${emp.employmentType}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">วันที่เริ่มงาน</span><strong>${emp.joinDate}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:9px;"><span style="color:var(--text-muted);">หัวหน้างานโดยตรง</span><strong>คุณ${emp.manager}</strong></div>
                <div style="display:flex; justify-content:space-between;"><span style="color:var(--text-muted);">บัญชีรับเงินเดือน</span><strong>${emp.bankAccountMasked}</strong></div>
              </div>
            </div>
          </div>
        </div>
      `;
    } else if (state.profileTab === 'attendance_leave') {
      const empLeaves = HRData.leaveRequests.filter((l) => l.empId === emp.id);
      tabContent = `
        <div class="card" style="margin-bottom:20px;">
          <h2 class="card-title" style="margin-bottom:14px;">โควตาวันลาประจำปีของ คุณ${emp.name}</h2>
          <div class="grid-12">
            ${renderQuotaMiniCard('ลาพักร้อน (Annual)', emp.leaveQuota.annual, '#1B4D3E')}
            ${renderQuotaMiniCard('ลาป่วย (Sick)', emp.leaveQuota.sick, '#4B7F6C')}
            ${renderQuotaMiniCard('ลากิจ (Personal)', emp.leaveQuota.personal, '#B45B1E')}
          </div>
        </div>
        <div class="card">
          <h2 class="card-title" style="margin-bottom:12px;">ประวัติการยื่นลาล่าสุด</h2>
          ${empLeaves.length === 0 ? '<p style="color:var(--text-muted);">ยังไม่มีประวัติการลางานในรอบเดือนนี้</p>' : empLeaves.map((l) => `
            <div style="padding:12px; border:1px solid var(--border); border-radius:10px; margin-bottom:10px; display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
              <div>
                <strong>${l.leaveType}</strong> • <span>${l.isResignation || l.leaveType.includes('ขอลาออก') ? l.dateDisplay : `${l.dateDisplay} (${l.days} วัน)`}</span>
                <div style="font-size:12.5px; color:var(--text-muted);">${l.reason}</div>
              </div>
              <span class="badge badge-${l.statusType}">${l.status}</span>
            </div>
          `).join('')}
        </div>
      `;
    } else if (state.profileTab === 'payroll') {
      if (!canSeeSensitive) {
        tabContent = `
          <div class="card" style="text-align:center; padding:36px 20px;">
            <div style="width:56px;height:56px;border-radius:50%;background:var(--danger-soft);color:var(--danger);display:inline-flex;align-items:center;justify-content:center;margin-bottom:12px;">${Icons.lock}</div>
            <h2 class="card-title">จำกัดสิทธิ์การเข้าถึงข้อมูลเงินเดือนส่วนบุคคล (RBAC & PDPA)</h2>
            <p style="color:var(--text-muted); max-width:520px; margin:8px auto 0;">ตามนโยบายความปลอดภัยขององค์กร เฉพาะเจ้าตัวพนักงานและฝ่ายทรัพยากรมนุษย์ (HR Admin) ที่ได้รับสิทธิ์เท่านั้นจึงจะสามารถดูรายละเอียดฐานเงินเดือนรายบุคคลได้</p>
          </div>
        `;
      } else {
        tabContent = `
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">สรุปเงินเดือนและสวัสดิการของ คุณ${emp.name}</h2>
                <p class="card-subtitle">ป้องกันการเปิดเผยข้อมูลหน้าจอด้วยระบบ PIN Security</p>
              </div>
              <div style="display:flex; gap:8px; flex-wrap:wrap;">
                ${role.permissions.canManagePayrollIndividual ? `
                  <button type="button" class="btn btn-outline btn-sm" data-edit-payroll="${emp.id}">${Icons.edit} แก้ไขเงินเดือน/รายการหัก</button>
                ` : ''}
                <button type="button" class="btn ${state.securityUnlocked ? 'btn-outline' : 'btn-primary'} btn-sm" data-action="toggle-security-pin">
                  ${state.securityUnlocked ? Icons.lock + ' ล็อกข้อมูล' : Icons.unlock + ' ปลดล็อกด้วย PIN (1234)'}
                </button>
              </div>
            </div>
            <div class="grid-12">
              <div class="col-4"><div style="padding:14px;background:var(--bg-subtle);border-radius:12px;"><span>ฐานเงินเดือน</span><div style="font-size:22px;font-weight:700;">${maskCurrency(emp.baseSalary)}</div></div></div>
              <div class="col-4"><div style="padding:14px;background:var(--bg-subtle);border-radius:12px;"><span>ค่าตำแหน่ง + OT</span><div style="font-size:22px;font-weight:700;color:var(--success);">${maskCurrency(emp.allowance + emp.otPay)}</div></div></div>
              <div class="col-4"><div style="padding:14px;background:var(--primary-soft);border:1px solid var(--primary-border);border-radius:8px;"><span>เงินได้สุทธิ (Net Pay)</span><div style="font-size:22px;font-weight:700;color:var(--primary);">${maskCurrency(netPay)}</div></div></div>
            </div>
          </div>
        `;
      }
    } else if (state.profileTab === 'performance') {
      tabContent = `
        <div class="grid-12">
          <div class="col-6">
            <div class="card">
              <h2 class="card-title">กราฟสมรรถนะรายบุคคล (Competency Radar)</h2>
              ${HRCharts.renderRadarChart(emp.competencies)}
            </div>
          </div>
          <div class="col-6">
            <div class="card">
              <h2 class="card-title" style="margin-bottom:12px;">คะแนนประเมินผลรวม: ${emp.kpiScore}/100 (เกรด ${emp.grade})</h2>
              ${Object.entries({
                'คุณภาพและความถูกต้องของงาน': emp.competencies.quality,
                'การทำงานเป็นทีมและการสื่อสาร': emp.competencies.teamwork,
                'ภาวะผู้นำและการตัดสินใจ': emp.competencies.leadership,
                'ความคิดริเริ่มและนวัตกรรม': emp.competencies.innovation,
                'วินัยและการตรงต่อเวลา': emp.competencies.punctuality
              }).map(([label, val]) => `
                <div style="margin-bottom:14px;">
                  <div style="display:flex;justify-content:space-between;font-size:13.5px;margin-bottom:5px;">
                    <span>${label}</span><strong>${val}%</strong>
                  </div>
                  <div class="progress-track"><div class="progress-fill" style="width:${val}%; background:#1B4D3E;"></div></div>
                </div>
              `).join('')}
            </div>
          </div>
        </div>
      `;
    }

    return `
      <section aria-labelledby="profile-heading">
        <div class="page-header">
          <div>
            <h1 id="profile-heading">Employee Profile — ข้อมูลบุคลากรรายบุคคล</h1>
            <p>แสดงประวัติการทำงาน สถานะเวลาเข้างาน วันลา เงินเดือน และผลการประเมินอย่างเป็นระบบ</p>
          </div>
          <div class="page-actions">
            ${role.id !== 'employee' && !isSelf ? `<button type="button" class="btn btn-outline" data-goto="employees">← กลับหน้ารายชื่อบุคลากร</button>` : ''}
            ${isSelf ? `<button type="button" class="btn btn-primary" data-action="edit-self-contact">${Icons.edit} แก้ไขโปรไฟล์ส่วนตัวของฉัน</button>` : ''}
            ${role.permissions.canManageEmployees ? `<button type="button" class="btn ${isSelf ? 'btn-outline' : 'btn-primary'}" data-edit-emp="${emp.id}">${Icons.edit} ${isSelf ? 'แก้ไขข้อมูลตำแหน่ง/เงินเดือน (HR)' : 'แก้ไขข้อมูลพนักงาน'}</button>` : ''}
            ${role.permissions.canManageEmployees && isApprovedResignation(emp) && emp.id !== role.userEmpId ? `<button type="button" class="btn btn-danger" data-delete-emp="${emp.id}">${Icons.trash} ลบรายชื่อพนักงาน (อนุมัติลาออกแล้ว)</button>` : ''}
          </div>
        </div>

        <div class="card" style="margin-bottom:20px;">
          <div style="display:flex; align-items:center; justify-content:space-between; gap:18px; flex-wrap:wrap;">
            <div style="display:flex; align-items:center; gap:18px; flex-wrap:wrap;">
              <div style="display:flex; flex-direction:column; align-items:center; gap:6px;">
                ${renderAvatarHtml(emp, 'emp-avatar', 'width:78px; height:78px; font-size:24px;')}
                ${isSelf ? `
                  <label for="quick-avatar-upload" class="text-btn" style="font-size:11.8px; padding:2px 6px; cursor:pointer; border:1px solid var(--border); background:var(--bg-subtle);">
                    เปลี่ยนรูปโปรไฟล์
                  </label>
                  <input type="file" id="quick-avatar-upload" accept="image/*" class="sr-only" />
                ` : ''}
              </div>
              <div>
                <div style="display:flex; align-items:center; gap:10px; flex-wrap:wrap;">
                  <h2 style="margin:0; font-size:22px;">คุณ${emp.name}</h2>
                  <span class="badge badge-${emp.statusType}"><span class="badge-dot"></span>${emp.status}</span>
                </div>
                <p style="margin:4px 0; font-size:15px; color:var(--text-secondary); font-weight:600;">${emp.position} • แผนก${emp.department}</p>
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; font-size:13px; color:var(--text-muted);">
                  <span>รหัส ${emp.id} • รูปแบบปฏิบัติงาน: <strong style="color:var(--text-primary);">${emp.workMode}</strong> • เริ่มงาน ${emp.joinDate}</span>
                  ${isSelf ? `<button type="button" class="text-btn" style="font-size:12px; padding:2px 7px;" data-action="edit-self-contact">${Icons.edit} แก้รูปแบบปฏิบัติงาน</button>` : ''}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div class="tabs-bar" role="tablist" aria-label="หมวดข้อมูลโปรไฟล์พนักงาน">
          <button type="button" class="tab-btn ${state.profileTab === 'personal' ? 'active' : ''}" data-profile-tab="personal">ข้อมูลส่วนบุคคลและประวัติ</button>
          <button type="button" class="tab-btn ${state.profileTab === 'attendance_leave' ? 'active' : ''}" data-profile-tab="attendance_leave">เวลาเข้างานและวันลา</button>
          <button type="button" class="tab-btn ${state.profileTab === 'payroll' ? 'active' : ''}" data-profile-tab="payroll">เงินเดือนและสวัสดิการ (PIN)</button>
          <button type="button" class="tab-btn ${state.profileTab === 'performance' ? 'active' : ''}" data-profile-tab="performance">ผลการประเมิน (KPI)</button>
        </div>

        ${tabContent}
      </section>
    `;
  }

  /* ==========================================================================
     3. TIME ATTENDANCE (ระบบบันทึกเวลาเข้า–ออกงาน)
     ========================================================================== */
  function renderAttendanceView() {
    const role = getRoleConfig();
    const me = getCurrentUserEmployee();
    const myTodayLog = getTodayAttendanceForEmp(me.id);
    const isCheckedIn = Boolean(myTodayLog);
    const isCheckedOut = Boolean(myTodayLog && myTodayLog.checkOut !== '-');

    const logs = HRData.attendanceLogs.filter((l) => {
      if (role.id === 'employee') return l.empId === me.id;
      if (role.id === 'manager') return l.department === role.department;
      return true;
    });

    const myStatusSummary = !isCheckedIn
      ? 'ยังไม่ได้ลงเวลาเข้างานวันนี้ — กรุณาเลือกสถานที่และกดปุ่ม "ลงเวลาเข้างาน" ด้วยตนเอง'
      : (isCheckedOut
          ? `ลงเวลาครบแล้ว (เข้า ${myTodayLog.checkIn} น. • ออก ${myTodayLog.checkOut} น. • ${myTodayLog.hours})`
          : `กำลังปฏิบัติงาน (กดเข้างานเมื่อ ${myTodayLog.checkIn} น. • รูปแบบ: ${myTodayLog.mode})`);

    return `
      <section aria-labelledby="att-heading">
        <div class="page-header">
          <div>
            <h1 id="att-heading">ระบบบันทึกเวลาเข้า–ออกงาน (Time Attendance)</h1>
            <p>ผู้ใช้งานต้องกดบันทึกเวลาเข้างานและออกงานด้วยตนเอง (Manual Check-In / Check-Out) ไม่มีการลงเวลาให้อัตโนมัติ</p>
          </div>
          ${isCheckedIn ? `
            <div class="page-actions">
              <button type="button" class="btn btn-outline btn-sm" data-action="reset-today-clock" title="ล้างข้อมูลการลงเวลาของวันนี้เพื่อทดสอบกดลงเวลาใหม่">
                รีเซ็ตการลงเวลาวันนี้ (ทดสอบใหม่)
              </button>
            </div>
          ` : ''}
        </div>

        <div class="clock-banner" style="margin-bottom:22px;">
          <div>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin-bottom:8px;">
              <span class="badge badge-info">ผู้ใช้งาน: ${role.name} (${me.id})</span>
              <span class="badge ${isCheckedIn ? 'badge-success' : 'badge-warning'}">
                ${isCheckedIn ? (isCheckedOut ? 'ออกงานแล้ว' : 'เข้างานแล้ว') : 'ยังไม่ได้ลงเวลาเข้างาน'}
              </span>
            </div>
            <div class="live-time-display" id="live-clock-text">09:00:00</div>
            <p style="margin:4px 0 0; color:var(--text-secondary); font-size:13.8px;">${myStatusSummary}</p>
          </div>

          <div style="display:flex; align-items:center; gap:12px; flex-wrap:wrap;">
            <div>
              <label for="work-mode-select" style="display:block; font-size:12px; color:var(--text-muted); font-weight:600; margin-bottom:4px;">รูปแบบ/สถานที่ปฏิบัติงาน</label>
              <input type="text" id="work-mode-select" class="form-control" style="min-width:225px;" value="${state.selectedWorkMode}" placeholder="ระบุรูปแบบปฏิบัติงาน..." ${isCheckedIn ? 'disabled' : ''} />
            </div>
            <div style="padding-top:18px; display:flex; gap:10px; flex-wrap:wrap;">
              <button type="button" class="btn btn-success" data-action="clock-in" ${isCheckedIn ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''}>
                ${Icons.check} ลงเวลาเข้างาน (Check-In)
              </button>
              <button type="button" class="btn btn-danger" data-action="clock-out" ${!isCheckedIn || isCheckedOut ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''}>
                ${Icons.attendance} ลงเวลาออกงาน (Check-Out)
              </button>
            </div>
          </div>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">ตารางบันทึกเวลาเข้า–ออกงาน (${role.id === 'employee' ? 'ประวัติของฉัน' : (role.id === 'manager' ? 'สมาชิกในแผนก' : 'ภาพรวมทั้งองค์กร')})</h2>
              <p class="card-subtitle">อัปเดตข้อมูลแบบเรียลไทม์พร้อมตรวจสอบสถานะการมาสายและชั่วโมงทำงาน</p>
            </div>
          </div>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>วันที่</th>
                  <th>พนักงาน</th>
                  <th>แผนก</th>
                  <th>เวลาเข้างาน</th>
                  <th>เวลาออกงาน</th>
                  <th>รูปแบบ</th>
                  <th>ชั่วโมงทำงาน</th>
                  <th>สถานะ</th>
                </tr>
              </thead>
              <tbody>
                ${logs.map((row) => `
                  <tr>
                    <td>${row.date}</td>
                    <td><strong>คุณ${row.name}</strong></td>
                    <td>${row.department}</td>
                    <td><strong>${row.checkIn}</strong></td>
                    <td>${row.checkOut}</td>
                    <td>${row.mode}</td>
                    <td>${row.hours}</td>
                    <td><span class="badge badge-${row.statusType}">${row.status}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;
  }

  /* ==========================================================================
     4. LEAVE MANAGEMENT & APPROVAL WORKFLOW
     Requirement: แสดงประเภทการลา วันที่ลา จำนวนวัน สถานะการอนุมัติ + ฟอร์มหลัก + อนุมัติออนไลน์
     ========================================================================== */
  function renderLeaveView() {
    const role = getRoleConfig();
    const me = getCurrentUserEmployee();

    const visibleRequests = HRData.leaveRequests.filter((req) => {
      if (role.id === 'employee' && req.empId !== me.id) return false;
      if (role.id === 'manager' && req.department !== role.department) return false;
      if (state.leaveStatusFilter !== 'all' && req.status !== state.leaveStatusFilter) return false;
      return true;
    });

    return `
      <section aria-labelledby="leave-heading">
        <div class="page-header">
          <div>
            <h1 id="leave-heading">ระบบจัดการวันลาและการอนุมัติการลาออนไลน์</h1>
            <p>แสดงประเภทการลา วันที่ลา จำนวนวัน และสถานะใน Approval Workflow อย่างชัดเจน</p>
          </div>
          <div class="page-actions">
            <button type="button" class="btn btn-primary" data-action="open-leave-modal">${Icons.plus} ยื่นคำร้องขอลางานใหม่</button>
          </div>
        </div>

        <div class="grid-12" style="margin-bottom:22px;">
          ${renderQuotaMiniCard('สิทธิ์ลาพักร้อนของฉัน', me.leaveQuota.annual, '#1B4D3E')}
          ${renderQuotaMiniCard('สิทธิ์ลาป่วยของฉัน', me.leaveQuota.sick, '#4B7F6C')}
          ${renderQuotaMiniCard('สิทธิ์ลากิจธุระของฉัน', me.leaveQuota.personal, '#B45B1E')}
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">รายการคำร้องขอลางาน (${visibleRequests.length} รายการ)</h2>
              <p class="card-subtitle">${role.permissions.canApproveLeave ? 'คุณมีสิทธิ์อนุมัติหรือปฏิเสธคำร้องผ่านระบบออนไลน์ได้ทันที' : 'ติดตามสถานะการอนุมัติคำร้องของคุณแบบเรียลไทม์'}</p>
            </div>
            <div style="display:flex; gap:6px; flex-wrap:wrap;">
              ${['all', 'รออนุมัติ', 'อนุมัติแล้ว', 'ไม่อนุมัติ'].map((st) => `
                <button type="button" class="btn ${state.leaveStatusFilter === st ? 'btn-primary' : 'btn-outline'} btn-sm" data-leave-filter="${st}">
                  ${st === 'all' ? 'ทั้งหมด' : st}
                </button>
              `).join('')}
            </div>
          </div>

          <div style="display:grid; gap:14px;">
            ${visibleRequests.length === 0 ? `<p style="color:var(--text-muted); text-align:center; padding:24px;">ไม่พบรายการคำร้องขอลางานในสถานะที่เลือก</p>` : visibleRequests.map((req) => `
              <article style="border:1px solid var(--border); border-radius:14px; padding:18px; background:var(--bg-surface);">
                <div style="display:flex; align-items:flex-start; justify-content:space-between; gap:14px; flex-wrap:wrap;">
                  <div>
                    <div style="display:flex; align-items:center; gap:9px; flex-wrap:wrap; margin-bottom:6px;">
                      <span style="font-size:12.5px; font-weight:700; color:var(--primary);">${req.id}</span>
                      <strong style="font-size:16px;">คุณ${req.empName}</strong>
                      <span style="font-size:13px; color:var(--text-muted);">(${req.department})</span>
                    </div>

                    <!-- Explicit Required Leave Attributes: ประเภทการลา | วันที่ลา | จำนวนวัน | สถานะการอนุมัติ -->
                    <div style="display:flex; gap:18px; flex-wrap:wrap; font-size:13.8px; margin:8px 0; background:var(--bg-subtle); padding:10px 14px; border-radius:8px;">
                      <div><span style="color:var(--text-muted);">ประเภทคำร้อง:</span> <strong>${req.leaveType}</strong></div>
                      <div><span style="color:var(--text-muted);">${req.isResignation || req.leaveType.includes('ขอลาออก') ? 'วันที่มีผล:' : 'วันที่ลา:'}</span> <strong>${req.dateDisplay}</strong></div>
                      ${req.isResignation || req.leaveType.includes('ขอลาออก')
                        ? `<div><span style="color:var(--text-muted);">การดำเนินการ HR:</span> <strong>พ้นสภาพเมื่ออนุมัติ</strong></div>`
                        : `<div><span style="color:var(--text-muted);">จำนวนวัน:</span> <strong>${req.days} วัน</strong></div>`}
                    </div>

                    <p style="margin:6px 0 4px; font-size:13.8px; color:var(--text-secondary);"><strong>เหตุผลการลา:</strong> ${req.reason}</p>
                    ${req.approverNote ? `<p style="margin:4px 0 0; font-size:13px; color:var(--primary);"><strong>ความเห็นผู้อนุมัติ:</strong> ${req.approverNote}</p>` : ''}

                    <!-- Multi-Step Approval Workflow Stepper -->
                    <div class="workflow-stepper" aria-label="ขั้นตอนการอนุมัติใบลา">
                      <span class="workflow-step done">1. ยื่นคำร้อง (${req.submittedAt})</span>
                      <span aria-hidden="true" style="color:#94a3b8;">→</span>
                      <span class="workflow-step ${req.status === 'อนุมัติแล้ว' ? 'done' : (req.status === 'ไม่อนุมัติ' ? 'rejected' : 'current')}">
                        2. หัวหน้างานพิจารณา (${req.status})
                      </span>
                      <span aria-hidden="true" style="color:#94a3b8;">→</span>
                      <span class="workflow-step ${req.status === 'อนุมัติแล้ว' ? 'done' : ''}">
                        3. ฝ่าย HR บันทึกวันลา
                      </span>
                    </div>
                  </div>

                  <div style="display:flex; flex-direction:column; align-items:flex-end; gap:10px;">
                    <span class="badge badge-${req.statusType}" style="font-size:13px; padding:6px 13px;">
                      <span class="badge-dot"></span>สถานะ: ${req.status}
                    </span>

                    ${role.permissions.canApproveLeave && req.status === 'รออนุมัติ' ? `
                      <div style="display:flex; gap:8px;">
                        <button type="button" class="btn btn-success btn-sm" data-approve-leave="${req.id}">${Icons.check} อนุมัติคำร้อง</button>
                        <button type="button" class="btn btn-danger btn-sm" data-reject-leave="${req.id}">${Icons.x} ไม่อนุมัติ</button>
                      </div>
                    ` : ''}
                  </div>
                </div>
              </article>
            `).join('')}
          </div>
        </div>
      </section>
    `;
  }

  /* ==========================================================================
     5. PAYROLL & BENEFITS (ระบบจัดการเงินเดือนและสวัสดิการ + ระบบรักษาความปลอดภัย PIN)
     ========================================================================== */
  function renderPayrollView() {
    const role = getRoleConfig();
    const me = getCurrentUserEmployee();

    // Determine whose payslip can be inspected (RBAC strictly enforced!)
    let targetEmp = me;
    let payrollFilteredEmps = HRData.employees;
    if (role.permissions.canManagePayrollIndividual) {
      const pq = (state.payrollSearch || '').trim().toLowerCase();
      payrollFilteredEmps = HRData.employees.filter(
        (e) => !pq || e.name.toLowerCase().includes(pq) || e.id.toLowerCase().includes(pq) || e.department.toLowerCase().includes(pq) || e.position.toLowerCase().includes(pq)
      );
      targetEmp = payrollFilteredEmps.find((e) => e.id === state.payrollSelectedEmpId)
        || payrollFilteredEmps[0]
        || HRData.employees.find((e) => e.id === state.payrollSelectedEmpId)
        || me;
    }

    const totalIncome = targetEmp.baseSalary + targetEmp.allowance + targetEmp.otPay;
    const totalDeduct = targetEmp.socialSecurity + targetEmp.pvdDeduction + targetEmp.taxDeduction;
    const netPay = totalIncome - totalDeduct;

    return `
      <section aria-labelledby="payroll-heading">
        <div class="page-header">
          <div>
            <h1 id="payroll-heading">ระบบจัดการเงินเดือนและสวัสดิการ (Payroll & Benefits)</h1>
            <p>จัดหมวดหมู่รายได้ รายการหัก และสวัสดิการให้เข้าใจง่าย พร้อมระบบรักษาความปลอดภัยข้อมูลส่วนบุคคล</p>
          </div>
          <div class="page-actions">
            ${role.permissions.canManagePayrollIndividual ? `
              <div class="search-input-wrap" style="min-width:205px;">
                ${Icons.search}
                <input type="search" id="payroll-search-input" class="form-control" placeholder="พิมพ์ค้นหาชื่อพนักงาน..." value="${state.payrollSearch}" aria-label="ค้นหาชื่อพนักงานในระบบเงินเดือน" />
              </div>
              <label for="payroll-emp-select" class="sr-only">เลือกพนักงานเพื่อตรวจสอบและแก้ไขเงินเดือน</label>
              <select id="payroll-emp-select" class="form-control" style="width:auto;" aria-label="เลือกพนักงานเพื่อจัดการเงินเดือน">
                ${(payrollFilteredEmps.length ? payrollFilteredEmps : [targetEmp]).map((e) => `<option value="${e.id}" ${targetEmp.id === e.id ? 'selected' : ''}>คุณ${e.name} (${e.id})</option>`).join('')}
              </select>
              <button type="button" class="btn btn-primary" data-edit-payroll="${targetEmp.id}">${Icons.edit} แก้ไขเงินเดือนและรายการหัก</button>
            ` : ''}
            <button type="button" class="btn btn-outline" data-action="open-payslip-modal">${Icons.download} เปิดใบสลิปเงินเดือน (e-Payslip)</button>
          </div>
        </div>

        <!-- Mandatory Security Verification Banner -->
        <div class="security-gate-card">
          <div>
            <div style="display:inline-flex; align-items:center; gap:7px; background:#EDE6D6; color:#7A4414; padding:4px 10px; border-radius:5px; font-size:12px; font-weight:600; margin-bottom:8px;">
              ${Icons.shield}
              <span>การคุ้มครองข้อมูลเงินเดือนส่วนบุคคล (PDPA)</span>
            </div>
            <h2>${state.securityUnlocked ? 'ปลดล็อกการแสดงผลข้อมูลเงินเดือนแล้ว' : 'ข้อมูลเงินเดือนถูกซ่อนไว้เพื่อความปลอดภัย'}</h2>
            <p>${state.securityUnlocked ? 'คุณกำลังเข้าถึงข้อมูลชั้นความลับ ระบบบันทึกประวัติการเข้าดูข้อมูล (Audit Log) และสามารถกดล็อกหน้าจอได้ทันทีเมื่อใช้งานเสร็จ' : 'กรุณายืนยันรหัสความปลอดภัย 4 หลัก (รหัสสาธิต: 1234) เพื่อเปิดดูตัวเลขเงินเดือน ภาษี และสลิปเงินเดือนบนหน้าจอหรือมือถือ'}</p>
          </div>
          <button type="button" class="btn ${state.securityUnlocked ? 'btn-danger' : 'btn-primary'}" style="min-width:210px;" data-action="toggle-security-pin">
            ${state.securityUnlocked ? Icons.lock + ' ล็อกข้อมูลเงินเดือนทันที' : Icons.unlock + ' ยืนยันรหัส PIN เพื่อดูข้อมูล'}
          </button>
        </div>

        <!-- Categorized Payroll Breakdown -->
        <div class="grid-12" style="margin-bottom:22px;">
          <div class="col-4">
            <div class="card" style="height:100%;">
              <h2 class="card-title" style="color:var(--success);">หมวดที่ 1: รายได้ (Earnings)</h2>
              <p class="card-subtitle" style="margin-bottom:16px;">งวดประจำเดือน ธันวาคม 2569 • คุณ${targetEmp.name}</p>
              <div style="display:grid; gap:12px; font-size:14px;">
                <div style="display:flex; justify-content:space-between;"><span>เงินเดือนพื้นฐาน (Base Salary)</span><strong>${maskCurrency(targetEmp.baseSalary)}</strong></div>
                <div style="display:flex; justify-content:space-between;"><span>ค่าตำแหน่ง / เบี้ยขยัน</span><strong>${maskCurrency(targetEmp.allowance)}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:12px;"><span>ค่าล่วงเวลา (OT)</span><strong>${maskCurrency(targetEmp.otPay)}</strong></div>
                <div style="display:flex; justify-content:space-between; font-size:15px; color:var(--success);"><strong>รวมรายได้ทั้งหมด</strong><strong>${maskCurrency(totalIncome)}</strong></div>
              </div>
            </div>
          </div>

          <div class="col-4">
            <div class="card" style="height:100%;">
              <h2 class="card-title" style="color:var(--danger);">หมวดที่ 2: รายการหัก (Deductions)</h2>
              <p class="card-subtitle" style="margin-bottom:16px;">รายการหักตามกฎหมายและกองทุนสวัสดิการ</p>
              <div style="display:grid; gap:12px; font-size:14px;">
                <div style="display:flex; justify-content:space-between;"><span>ประกันสังคม (Social Security)</span><strong>${maskCurrency(targetEmp.socialSecurity)}</strong></div>
                <div style="display:flex; justify-content:space-between;"><span>กองทุนสำรองเลี้ยงชีพ (PVD)</span><strong>${maskCurrency(targetEmp.pvdDeduction)}</strong></div>
                <div style="display:flex; justify-content:space-between; border-bottom:1px solid var(--border); padding-bottom:12px;"><span>ภาษีหัก ณ ที่จ่าย (ภ.ง.ด.1)</span><strong>${maskCurrency(targetEmp.taxDeduction)}</strong></div>
                <div style="display:flex; justify-content:space-between; font-size:15px; color:var(--danger);"><strong>รวมรายการหักทั้งหมด</strong><strong>${maskCurrency(totalDeduct)}</strong></div>
              </div>
            </div>
          </div>

          <div class="col-4">
            <div class="card" style="height:100%; background:#F6F8F6; border-color:var(--primary-border);">
              <h2 class="card-title" style="color:var(--primary);">หมวดที่ 3: เงินได้สุทธิ (Net Pay)</h2>
              <p class="card-subtitle" style="margin-bottom:16px;">โอนเข้าบัญชี ${targetEmp.bankAccountMasked}</p>
              <div style="font-size:32px; font-weight:700; color:var(--text-primary); margin:14px 0 8px;">${maskCurrency(netPay)}</div>
              <span class="badge badge-success" style="margin-bottom:16px;">สถานะ: จ่ายโอนเรียบร้อย (25 ธ.ค. 2569)</span>
              <div style="font-size:13px; color:var(--text-secondary);">
                ผู้มีสิทธิ์เข้าถึงหน้านี้: <strong>${role.permissions.canManagePayrollIndividual ? 'ฝ่าย HR Admin (ตรวจสอบได้ทุกบัญชี)' : 'เฉพาะข้อมูลของตนเอง (Self-Only RBAC)'}</strong>
              </div>
            </div>
          </div>
        </div>

        <!-- Categorized Benefits Section -->
        <div class="card">
          <div class="card-header">
            <div>
              <h2 class="card-title">หมวดสวัสดิการและสิทธิประโยชน์พนักงาน (Employee Benefits)</h2>
              <p class="card-subtitle">แยกตามหมวดหมู่ให้ตรวจสอบวงเงินคงเหลือได้สะดวก${role.permissions.canManagePayrollIndividual ? ' • ฝ่าย HR สามารถเพิ่ม แก้ไข หรือลบรายการสวัสดิการได้' : ''}</p>
            </div>
            ${role.permissions.canManagePayrollIndividual ? `
              <button type="button" class="btn btn-primary btn-sm" data-action="open-add-benefit">${Icons.plus} เพิ่มสวัสดิการใหม่</button>
            ` : ''}
          </div>
          <div class="grid-12">
            ${HRData.benefitsCatalog.map((b, idx) => `
              <div class="col-6">
                <div style="border:1px solid var(--border); border-radius:10px; padding:16px; height:100%; background:var(--bg-subtle); display:flex; flex-direction:column; justify-content:space-between; gap:10px;">
                  <div>
                    <div style="display:flex; justify-content:space-between; align-items:center; gap:8px; margin-bottom:6px; flex-wrap:wrap;">
                      <span style="font-size:12px; font-weight:700; color:var(--primary);">${b.category}</span>
                      <span class="badge badge-success">${b.badge}</span>
                    </div>
                    <h3 style="margin:0 0 6px; font-size:15.5px;">${b.title}</h3>
                    <p style="margin:0; font-size:13.5px; color:var(--text-secondary);">${b.coverage}</p>
                  </div>
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; padding-top:8px; border-top:1px solid var(--border);">
                    <strong style="font-size:13.5px; color:var(--success);">● ${b.remaining}</strong>
                    ${role.permissions.canManagePayrollIndividual ? `
                      <div style="display:flex; gap:6px;">
                        <button type="button" class="btn btn-outline btn-sm" data-edit-benefit="${idx}">${Icons.edit} แก้ไข</button>
                        <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger); border-color:var(--border);" data-delete-benefit="${idx}">${Icons.trash} ลบ</button>
                      </div>
                    ` : ''}
                  </div>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </section>
    `;
  }

  /* ==========================================================================
     6. PERFORMANCE EVALUATION (กราฟและ Progress Visualization)
     ========================================================================== */
  function renderPerformanceView() {
    const role = getRoleConfig();
    const me = getCurrentUserEmployee();
    const baseSelectable = HRData.employees.filter((e) => {
      if (role.id === 'employee') return e.id === me.id;
      if (role.id === 'manager') return e.department === role.department;
      return true;
    });

    const q = (state.perfSearch || '').trim().toLowerCase();
    const selectableEmployees = baseSelectable.filter(
      (e) => !q || e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q) || e.position.toLowerCase().includes(q) || e.department.toLowerCase().includes(q)
    );

    const targetEmp = selectableEmployees.find((e) => e.id === state.perfSelectedEmpId)
      || selectableEmployees[0]
      || baseSelectable.find((e) => e.id === state.perfSelectedEmpId)
      || baseSelectable[0]
      || me;

    const okrItems = [
      { title: 'OKR 1: ส่งมอบงานตามเป้าหมายหลักของไตรมาส (Key Deliverables)', score: targetEmp.competencies.quality, target: 'เป้าหมาย >= 85%' },
      { title: 'OKR 2: การทำงานร่วมกันข้ามสายงาน (Cross-functional Collaboration)', score: targetEmp.competencies.teamwork, target: 'เป้าหมาย >= 85%' },
      { title: 'OKR 3: การพัฒนานวัตกรรมและปรับปรุงกระบวนการทำงาน', score: targetEmp.competencies.innovation, target: 'เป้าหมาย >= 80%' },
      { title: 'OKR 4: ภาวะผู้นำ การแก้ปัญหา และการพัฒนาทีม', score: targetEmp.competencies.leadership, target: 'เป้าหมาย >= 80%' },
      { title: 'OKR 5: วินัยการปฏิบัติงานและความตรงต่อเวลา', score: targetEmp.competencies.punctuality, target: 'เป้าหมาย >= 90%' }
    ];

    return `
      <section aria-labelledby="perf-heading">
        <div class="page-header">
          <div>
            <h1 id="perf-heading">ระบบประเมินผลการปฏิบัติงาน (Performance Evaluation)</h1>
            <p>แสดงผลการประเมินในรูปแบบกราฟสมรรถนะ 5 มิติ (Radar Chart) และแถบความคืบหน้า (Progress Visualization)</p>
          </div>
          <div class="page-actions">
            ${role.permissions.canEvaluateAll ? `
              <button type="button" class="btn btn-primary" data-action="open-evaluate-modal" data-emp-id="${targetEmp.id}">
                ${Icons.edit} บันทึก/ปรับคะแนนประเมิน (คุณ${targetEmp.name})
              </button>
            ` : ''}
          </div>
        </div>

        ${baseSelectable.length > 1 ? `
          <div class="filter-bar" role="search" aria-label="ค้นหาและเลือกพนักงานเพื่อประเมินผล">
            <div class="search-input-wrap">
              ${Icons.search}
              <input type="search" id="perf-search-input" class="form-control" placeholder="พิมพ์ค้นหาชื่อพนักงาน, รหัส EMP, ตำแหน่ง หรือแผนก..." value="${state.perfSearch}" aria-label="พิมพ์ค้นหาชื่อพนักงานเพื่อประเมินผล" />
            </div>
            <div style="min-width:260px;">
              <label for="perf-emp-select" class="sr-only">เลือกพนักงานเพื่อดูผลการประเมิน</label>
              <select id="perf-emp-select" class="form-control" aria-label="เลือกพนักงานเพื่อดูผลการประเมิน">
                ${(selectableEmployees.length ? selectableEmployees : [targetEmp]).map((e) => `<option value="${e.id}" ${targetEmp.id === e.id ? 'selected' : ''}>คุณ${e.name} (${e.id} • ${e.position})</option>`).join('')}
              </select>
            </div>
          </div>
        ` : ''}

        <div class="grid-12" style="margin-bottom:22px;">
          <div class="col-5">
            <div class="card" style="height:100%;">
              <div class="card-header">
                <div>
                  <h2 class="card-title">กราฟวิเคราะห์สมรรถนะ 5 ด้าน</h2>
                  <p class="card-subtitle">คุณ${targetEmp.name} • รอบประเมิน Q4/2569</p>
                </div>
                <span class="badge badge-info" style="font-size:14px; padding:6px 12px;">เกรด ${targetEmp.grade} (${targetEmp.kpiScore}%)</span>
              </div>
              ${HRCharts.renderRadarChart(targetEmp.competencies)}
            </div>
          </div>

          <div class="col-7">
            <div class="card" style="height:100%;">
              <div class="card-header">
                <div>
                  <h2 class="card-title">ความคืบหน้าตัวชี้วัดผลงานหลัก (KPI & OKR Progress Visualization)</h2>
                  <p class="card-subtitle">วัดผลตามเกณฑ์มาตรฐานของตำแหน่ง ${targetEmp.position}</p>
                </div>
              </div>
              <div style="display:grid; gap:16px;">
                ${okrItems.map((item) => {
                  const barColor = item.score >= 90 ? '#1B4D3E' : (item.score >= 80 ? '#4B7F6C' : '#B45B1E');
                  return `
                    <div>
                      <div style="display:flex; justify-content:space-between; align-items:baseline; gap:8px; margin-bottom:6px;">
                        <strong style="font-size:14px;">${item.title}</strong>
                        <span style="font-size:13px; font-weight:700; color:${barColor};">${item.score}/100 <small style="color:var(--text-muted);font-weight:500;">(${item.target})</small></span>
                      </div>
                      <div class="progress-track" style="height:11px;">
                        <div class="progress-fill" style="width:${item.score}%; background:${barColor};"></div>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            </div>
          </div>
        </div>

        ${role.id !== 'employee' ? `
          <div class="card">
            <div class="card-header">
              <div>
                <h2 class="card-title">สรุปผลการประเมินบุคลากรเปรียบเทียบในทีม/องค์กร</h2>
                <p class="card-subtitle">ช่วยผู้บริหาร หัวหน้างาน และ HR พิจารณาแผนพัฒนาศักยภาพรายบุคคล</p>
              </div>
            </div>
            <div class="table-responsive">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>พนักงาน</th>
                    <th>ตำแหน่ง</th>
                    <th>แผนก</th>
                    <th>ความคืบหน้า KPI รวม</th>
                    <th>คะแนน</th>
                    <th>ระดับเกรด</th>
                    <th>จัดการ</th>
                  </tr>
                </thead>
                <tbody>
                  ${selectableEmployees.length === 0 ? `<tr><td colspan="7" style="text-align:center; color:var(--text-muted); padding:20px;">ไม่พบรายชื่อพนักงานที่ค้นหา</td></tr>` : selectableEmployees.map((e) => `
                    <tr style="${e.id === targetEmp.id ? 'background:var(--primary-soft);' : ''}">
                      <td><strong>คุณ${e.name}</strong> <span style="font-size:12px; color:var(--text-muted);">(${e.id})</span></td>
                      <td>${e.position}</td>
                      <td>${e.department}</td>
                      <td style="min-width:160px;">
                        <div class="progress-track"><div class="progress-fill" style="width:${e.kpiScore}%; background:${e.kpiScore >= 90 ? '#1B4D3E' : '#4B7F6C'};"></div></div>
                      </td>
                      <td><strong>${e.kpiScore}/100</strong></td>
                      <td><span class="badge badge-${e.kpiScore >= 88 ? 'success' : 'info'}">เกรด ${e.grade}</span></td>
                      <td>
                        <div style="display:flex; gap:6px;">
                          <button type="button" class="btn btn-outline btn-sm" data-select-perf-emp="${e.id}">ดูกราฟ</button>
                          ${role.permissions.canEvaluateAll ? `<button type="button" class="btn btn-primary btn-sm" data-action="open-evaluate-modal" data-emp-id="${e.id}">ประเมิน</button>` : ''}
                        </div>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}
      </section>
    `;
  }

  /* ==========================================================================
     7. RECRUITMENT & JOB POSITIONS (ตำแหน่งงานและการรับสมัครบุคลากร)
     ========================================================================== */
  function renderRecruitmentView() {
    const role = getRoleConfig();
    const totalVacancies = HRData.jobPositions.reduce((s, j) => s + j.headcount, 0);
    const totalApplicants = HRData.jobPositions.reduce((s, j) => s + j.applicants, 0);
    const applicants = HRData.applicants || [];
    const stageOptions = ['สมัครใหม่', 'คัดกรองแล้ว', 'นัดสัมภาษณ์', 'เสนอสัญญา', 'รับเข้าทำงาน', 'ไม่ผ่าน'];

    return `
      <section aria-labelledby="rec-heading">
        <div class="page-header">
          <div>
            <h1 id="rec-heading">ระบบจัดการตำแหน่งงานและการรับสมัครบุคลากร (ATS)</h1>
            <p>เปิดรับสมัครรวม ${totalVacancies} อัตรา จาก ${HRData.jobPositions.length} ตำแหน่งงาน • ผู้สมัครออนไลน์ ${applicants.length} คน • สะสม ${totalApplicants} คน</p>
          </div>
          <div class="page-actions">
            ${role.permissions.canManageRecruitment ? `<button type="button" class="btn btn-primary" data-action="open-job-modal">${Icons.plus} เปิดรับตำแหน่งงานใหม่</button>` : ''}
          </div>
        </div>

        <div class="card" style="margin-bottom:22px;">
          <div class="card-header">
            <div>
              <h2 class="card-title">รายชื่อผู้สมัครงานออนไลน์ (${applicants.length} คน)</h2>
              <p class="card-subtitle">รายการใบสมัครที่ส่งเข้ามาจากเมนูสมัครงานหน้าเข้าสู่ระบบ</p>
            </div>
          </div>
          ${applicants.length === 0 ? `<p style="color:var(--text-muted); margin:0;">ยังไม่มีใบสมัครออนไลน์ในขณะนี้</p>` : `
            <div class="table-responsive">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>ผู้สมัคร</th>
                    <th>ตำแหน่งที่สมัคร</th>
                    <th>ติดต่อ</th>
                    <th>ประสบการณ์</th>
                    <th>การศึกษา</th>
                    <th>แนะนำตัว</th>
                    <th>สถานะ</th>
                  </tr>
                </thead>
                <tbody>
                  ${applicants.map((app) => {
                    const currentStage = app.stage || 'สมัครใหม่';
                    return `
                      <tr>
                        <td>
                          <strong>${escapeHtml(app.fullName)}</strong>
                          <div style="font-size:11.5px; color:var(--text-muted);">${escapeHtml(app.id)} • ${escapeHtml(app.appliedAt || '')}</div>
                        </td>
                        <td>
                          <strong>${escapeHtml(app.jobTitle)}</strong>
                          <div style="font-size:12px; color:var(--text-muted);">${escapeHtml(app.department)}</div>
                        </td>
                        <td>
                          <div>${escapeHtml(app.phone)}</div>
                          <div style="font-size:12px; color:var(--text-muted);">${escapeHtml(app.email)}</div>
                        </td>
                        <td>${escapeHtml(app.experienceYears)} ปี</td>
                        <td>${escapeHtml(app.education)}</td>
                        <td style="max-width:240px; font-size:12.8px; color:var(--text-secondary);">${escapeHtml(app.intro || '-')}</td>
                        <td>
                          ${role.permissions.canManageRecruitment ? `
                            <select class="form-control" style="min-height:34px; padding:4px 8px; font-size:12.5px; min-width:128px;" data-applicant-stage="${escapeHtml(app.id)}" aria-label="เปลี่ยนสถานะผู้สมัคร ${escapeHtml(app.fullName)}">
                              ${stageOptions.map((opt) => `<option value="${opt}" ${currentStage === opt ? 'selected' : ''}>${opt}</option>`).join('')}
                            </select>
                          ` : `<span class="badge badge-${app.stageType || 'info'}">${escapeHtml(currentStage)}</span>`}
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>

        <div class="grid-12" style="margin-bottom:22px;">
          ${HRData.jobPositions.map((job) => `
            <div class="col-6">
              <article class="card" style="height:100%;">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:10px; margin-bottom:8px;">
                  <div>
                    <span style="font-size:12px; font-weight:700; color:var(--primary);">${job.id} • ${job.department}</span>
                    <h2 style="margin:3px 0 4px; font-size:17px;">${job.title}</h2>
                  </div>
                  <span class="badge badge-${job.urgencyType}">${job.urgency}</span>
                </div>
                <p style="margin:0 0 12px; font-size:13.5px; color:var(--text-secondary);">อัตราที่เปิดรับ: <strong>${job.headcount} อัตรา</strong> • ช่วงเงินเดือน: <strong>${job.salaryRange}</strong></p>

                <div style="display:grid; grid-template-columns:repeat(5,1fr); gap:6px; text-align:center; background:var(--bg-subtle); padding:10px; border-radius:10px; font-size:12px;">
                  <div><strong style="display:block;font-size:16px;color:var(--text-primary);">${job.stages.applied}</strong>สมัครใหม่</div>
                  <div><strong style="display:block;font-size:16px;color:var(--primary);">${job.stages.screening}</strong>คัดกรอง</div>
                  <div><strong style="display:block;font-size:16px;color:var(--purple);">${job.stages.interview}</strong>สัมภาษณ์</div>
                  <div><strong style="display:block;font-size:16px;color:var(--warning);">${job.stages.offer}</strong>เสนอสัญญา</div>
                  <div><strong style="display:block;font-size:16px;color:var(--success);">${job.stages.hired}</strong>รับแล้ว</div>
                </div>
              </article>
            </div>
          `).join('')}
        </div>
      </section>
    `;
  }

  /* ==========================================================================
     8. INTERNAL ANNOUNCEMENTS (ข่าวสารและประกาศภายในองค์กร)
     ========================================================================== */
  function renderAnnouncementsView() {
    const role = getRoleConfig();
    return `
      <section aria-labelledby="ann-heading">
        <div class="page-header">
          <div>
            <h1 id="ann-heading">ระบบแจ้งข่าวสารและประกาศภายในองค์กร</h1>
            <p>ศูนย์กลางการสื่อสารนโยบาย วันหยุด สวัสดิการ และกิจกรรมสำคัญสำหรับบุคลากรทุกคน</p>
          </div>
          <div class="page-actions">
            ${role.permissions.canPostAnnouncement ? `<button type="button" class="btn btn-primary" data-action="open-ann-modal">${Icons.plus} สร้างประกาศองค์กรใหม่</button>` : ''}
          </div>
        </div>

        <div style="display:grid; gap:16px;">
          ${HRData.announcements.length === 0 ? `<div class="card" style="text-align:center; color:var(--text-muted); padding:32px;">ยังไม่มีรายการประกาศข่าวสารในขณะนี้</div>` : HRData.announcements.map((a) => `
            <article class="card">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; margin-bottom:8px;">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                  ${a.pinned ? `<span class="badge badge-warning">ประกาศสำคัญ</span>` : ''}
                  <span class="badge badge-${a.badgeType}">${a.category}</span>
                  <span style="font-size:12.5px; color:var(--text-muted);">เผยแพร่เมื่อ ${a.date} • โดย ${a.author}</span>
                </div>
                ${role.permissions.canPostAnnouncement ? `
                  <div style="display:flex; gap:6px;">
                    <button type="button" class="btn btn-outline btn-sm" data-edit-ann="${a.id}">${Icons.edit} แก้ไขประกาศ</button>
                    <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger); border-color:var(--border);" data-delete-ann="${a.id}">${Icons.trash} ลบ</button>
                  </div>
                ` : ''}
              </div>
              <h2 style="margin:4px 0 8px; font-size:18px;">${a.title}</h2>
              <p style="margin:0; color:var(--text-secondary); font-size:14.5px; line-height:1.65;">${a.summary}</p>
            </article>
          `).join('')}
        </div>
      </section>
    `;
  }

  /* ==========================================================================
     9. HR REPORTS & ANALYTICS (รายงานข้อมูลทรัพยากรมนุษย์)
     ========================================================================== */
  function renderReportsView() {
    const stats = HRData.orgStats;
    return `
      <section aria-labelledby="rep-heading">
        <div class="page-header">
          <div>
            <h1 id="rep-heading">ระบบรายงานข้อมูลทรัพยากรมนุษย์ (HR Analytics & Reports)</h1>
            <p>สรุปดัชนีชี้วัดด้านบุคลากร อัตราการเข้างาน การลา และโครงสร้างงบประมาณสำหรับผู้บริหารและฝ่าย HR</p>
          </div>
          <div class="page-actions">
            <button type="button" class="btn btn-primary" data-action="export-csv">${Icons.download} ส่งออกรายงาน CSV (Excel)</button>
          </div>
        </div>

        <div class="grid-12" style="margin-bottom:22px;">
          <div class="col-6">
            <div class="card" style="height:100%;">
              <h2 class="card-title" style="margin-bottom:14px;">การกระจายผลการประเมินบุคลากรทั้งองค์กร</h2>
              ${HRCharts.renderDonutChart([
                { label: 'ระดับดีเยี่ยม (Grade A / A+)', value: 94, color: '#1B4D3E' },
                { label: 'ระดับดีมาก (Grade B+)', value: 112, color: '#5F8D7E' },
                { label: 'ระดับตามเกณฑ์มาตรฐาน (Grade B)', value: 36, color: '#C27838' },
                { label: 'อยู่ระหว่างแผนพัฒนา (PIP)', value: 6, color: '#9B2C2C' }
              ], '248 คน', 'ประเมินครบ 100%')}
            </div>
          </div>

          <div class="col-6">
            <div class="card" style="height:100%;">
              <h2 class="card-title" style="margin-bottom:14px;">สัดส่วนการใช้สิทธิ์วันลาสะสมทั้งปี (แยกตามประเภท)</h2>
              ${HRCharts.renderDonutChart([
                { label: 'ลาพักร้อนประจำปี', value: 620, unit: 'วัน', color: '#1B4D3E' },
                { label: 'ลาป่วย', value: 215, unit: 'วัน', color: '#5F8D7E' },
                { label: 'ลากิจธุระจำเป็น', value: 128, unit: 'วัน', color: '#C27838' },
                { label: 'ลาคลอด / ลาฝึกอบรม', value: 64, unit: 'วัน', color: '#3D525C' }
              ], '1,027', 'วันลารวมทั้งปี')}
            </div>
          </div>
        </div>

        <div class="card">
          <h2 class="card-title" style="margin-bottom:14px;">ตารางสรุปอัตรากำลังคนและค่าใช้จ่ายบุคลากรรายแผนกประจำเดือน ธ.ค. 2569</h2>
          <div class="table-responsive">
            <table class="data-table">
              <thead>
                <tr>
                  <th>แผนก</th>
                  <th>จำนวนบุคลากร</th>
                  <th>อัตราการมาทำงานเฉลี่ย</th>
                  <th>งบเงินเดือนและสวัสดิการ</th>
                  <th>ค่าเฉลี่ยต่อคน</th>
                </tr>
              </thead>
              <tbody>
                ${stats.departments.map((d) => {
                  const pct = ((d.present / d.count) * 100).toFixed(1);
                  const avg = Math.round(d.budget / d.count);
                  return `
                    <tr>
                      <td><strong>${d.name}</strong></td>
                      <td>${d.count} คน</td>
                      <td><span class="badge badge-success">${pct}%</span></td>
                      <td><strong>${formatCurrency(d.budget)}</strong></td>
                      <td>${formatCurrency(avg)}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    `;
  }

  /* ==========================================================================
     Interactive Modals & Main Forms (Week 6 Main Forms + Security + UX Spec)
     ========================================================================== */
  function openModal(title, bodyHtml, isLarge = false) {
    const backdrop = document.getElementById('modal-backdrop');
    const card = document.getElementById('modal-card');
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-body').innerHTML = bodyHtml;
    card.classList.toggle('modal-lg', isLarge);
    backdrop.classList.remove('hidden');
    const firstInput = backdrop.querySelector('input, select, textarea, button:not(#modal-close-btn)');
    if (firstInput) firstInput.focus();
  }

  function closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
  }

  // 1. Security PIN Verification Modal (Payroll & Personal Data Protection)
  function openSecurityPinModal() {
    openModal('ยืนยันตัวตนเพื่อเข้าถึงข้อมูลชั้นความลับ (PDPA Security)', `
      <form id="pin-verify-form">
        <p style="margin-top:0; color:var(--text-secondary);">ระบบรักษาความปลอดภัยสำหรับข้อมูลเงินเดือนและข้อมูลส่วนบุคคล กรุณากรอกรหัส PIN 4 หลักเพื่อปลดล็อกการแสดงผลชั่วคราว</p>
        <div class="form-group">
          <label for="security-pin-input" class="form-label">รหัสความปลอดภัย PIN (รหัสสำหรับทดสอบระบบ: 1234)</label>
          <input type="password" id="security-pin-input" class="form-control" maxlength="4" pattern="[0-9]{4}" placeholder="กรอกรหัส 4 หลัก เช่น 1234" value="1234" required />
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">${Icons.unlock} ยืนยันรหัส PIN</button>
        </div>
      </form>
    `);
  }

  // 2. Main Form: Leave & Resignation Request Form (Week 6 Primary Form)
  function openLeaveRequestModal() {
    const me = getCurrentUserEmployee();
    openModal('แบบฟอร์มยื่นคำร้องขอลางาน / ขอลาออกออนไลน์', `
      <form id="leave-request-form">
        <div style="background:var(--bg-subtle); padding:12px 14px; border-radius:8px; margin-bottom:16px; font-size:13.5px; border:1px solid var(--border);">
          ผู้ยื่นคำร้อง: <strong>คุณ${me.name}</strong> (${me.position} • แผนก${me.department})
        </div>
        <div class="form-group">
          <label for="leave-type-input" class="form-label">ประเภทการลา / คำร้อง *</label>
          <select id="leave-type-input" class="form-control" required>
            <option value="ลาพักร้อน (Annual Leave)">ลาพักร้อน (คงเหลือ ${me.leaveQuota.annual.total - me.leaveQuota.annual.used} วัน)</option>
            <option value="ลาป่วย (Sick Leave)">ลาป่วย (คงเหลือ ${me.leaveQuota.sick.total - me.leaveQuota.sick.used} วัน)</option>
            <option value="ลากิจธุระจำเป็น (Personal Leave)">ลากิจธุระจำเป็น (คงเหลือ ${me.leaveQuota.personal.total - me.leaveQuota.personal.used} วัน)</option>
            <option value="ขอลาออกจากการเป็นพนักงาน (Resignation)">ขอลาออกจากการเป็นพนักงาน (Resignation)</option>
          </select>
        </div>
        <div class="grid-12">
          <div class="col-6" id="leave-start-col">
            <div class="form-group">
              <label for="leave-start-input" id="leave-start-label" class="form-label">ตั้งแต่วันที่ *</label>
              <input type="date" id="leave-start-input" class="form-control" value="2027-01-11" required />
            </div>
          </div>
          <div class="col-6" id="leave-end-col">
            <div class="form-group">
              <label for="leave-end-input" class="form-label">ถึงวันที่ *</label>
              <input type="date" id="leave-end-input" class="form-control" value="2027-01-12" required />
            </div>
          </div>
        </div>
        <div class="form-group">
          <label for="leave-reason-input" id="leave-reason-label" class="form-label">เหตุผลการลาและการส่งมอบงานระหว่างลา *</label>
          <textarea id="leave-reason-input" class="form-control" placeholder="ระบุเหตุผลและรายละเอียดการส่งมอบงาน..." required></textarea>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">${Icons.check} ส่งคำร้องเข้าสู่ระบบอนุมัติ</button>
        </div>
      </form>
    `);
  }

  // 3. Main Form: Add New Employee Form (HR Role — Includes Phone & 13-digit National ID)
  function openAddEmployeeModal() {
    openModal('แบบฟอร์มลงทะเบียนประวัติพนักงานใหม่ (Employee Onboarding Form)', `
      <form id="add-employee-form">
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="new-emp-name" class="form-label">ชื่อ–นามสกุล (ภาษาไทย) *</label>
              <input type="text" id="new-emp-name" class="form-control" placeholder="เช่น ปวริศร์ เกียรติสกุล" required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="new-emp-nid" class="form-label">เลขประจำตัวประชาชน (13 หลัก) *</label>
              <input type="text" id="new-emp-nid" class="form-control" placeholder="เช่น 1-1020-01588-41-9 หรือตัวเลข 13 หลัก" maxlength="17" required />
            </div>
          </div>
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="new-emp-phone" class="form-label">เบอร์โทรศัพท์มือถือ *</label>
              <input type="tel" id="new-emp-phone" class="form-control" placeholder="เช่น 089-245-6789" required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="new-emp-email" class="form-label">อีเมลองค์กร *</label>
              <input type="email" id="new-emp-email" class="form-control" placeholder="name@smarthr.co.th" required />
            </div>
          </div>
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="new-emp-pos" class="form-label">ตำแหน่งงาน *</label>
              <input type="text" id="new-emp-pos" class="form-control" placeholder="เช่น Cloud Solutions Architect" required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="new-emp-dept" class="form-label">สังกัดแผนก *</label>
              <select id="new-emp-dept" class="form-control" required>
                ${HRData.orgStats.departments.map((d) => `<option value="${d.name}">${d.name}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="new-emp-edu" class="form-label">วุฒิการศึกษา</label>
              <input type="text" id="new-emp-edu" class="form-control" placeholder="เช่น วศ.บ. วิศวกรรมคอมพิวเตอร์" value="ปริญญาตรี" />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="new-emp-salary" class="form-label">ฐานเงินเดือนเริ่มต้น (บาท) *</label>
              <input type="number" id="new-emp-salary" class="form-control" min="15000" step="500" value="55000" required />
            </div>
          </div>
        </div>
        <div class="grid-12">
          <div class="col-4">
            <div class="form-group">
              <label for="new-emp-bank" class="form-label">บัญชีธนาคารรับเงินเดือน</label>
              <input type="text" id="new-emp-bank" class="form-control" value="KBANK •••-2-77100-•" />
            </div>
          </div>
          <div class="col-4">
            <div class="form-group">
              <label for="new-emp-status" class="form-label">สถานะการปฏิบัติงาน *</label>
              <select id="new-emp-status" class="form-control">
                <option value="ทดลองงาน">ทดลองงาน (120 วัน)</option>
                <option value="ปฏิบัติงานปกติ">ปฏิบัติงานปกติ</option>
                <option value="Work From Home">Work From Home</option>
              </select>
            </div>
          </div>
          <div class="col-4">
            <div class="form-group">
              <label for="new-emp-workmode" class="form-label">รูปแบบปฏิบัติงาน *</label>
              <input type="text" id="new-emp-workmode" class="form-control" value="สำนักงานใหญ่" placeholder="ระบุรูปแบบปฏิบัติงาน..." required />
            </div>
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">${Icons.plus} บันทึกข้อมูลบุคลากร</button>
        </div>
      </form>
    `);
  }

  // 3B. HR Edit Employee Modal
  function openEditEmployeeModal(empId) {
    const role = getRoleConfig();
    if (!role.permissions.canManageEmployees) {
      showToast('เฉพาะฝ่ายทรัพยากรมนุษย์ (HR) เท่านั้นที่สามารถแก้ไขทะเบียนประวัติพนักงานได้', 'warning');
      return;
    }
    const emp = HRData.employees.find((e) => e.id === empId);
    if (!emp) return;

    const statusOptions = ['ปฏิบัติงานปกติ', 'Work From Home', 'ลางานวันนี้', 'ทดลองงาน', 'ลาออก (อนุมัติแล้ว)'];

    openModal(`แก้ไขข้อมูลพนักงาน (HR) — คุณ${emp.name} (${emp.id})`, `
      <form id="edit-employee-form" data-emp-id="${emp.id}">
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="edit-emp-name" class="form-label">ชื่อ–นามสกุล *</label>
              <input type="text" id="edit-emp-name" class="form-control" value="${emp.name}" required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="edit-emp-nid" class="form-label">เลขประจำตัวประชาชน (13 หลัก) *</label>
              <input type="text" id="edit-emp-nid" class="form-control" value="${emp.nationalId || emp.nationalIdMasked}" maxlength="17" required />
            </div>
          </div>
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="edit-emp-phone" class="form-label">เบอร์โทรศัพท์มือถือ *</label>
              <input type="tel" id="edit-emp-phone" class="form-control" value="${emp.phone}" required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="edit-emp-email" class="form-label">อีเมลองค์กร *</label>
              <input type="email" id="edit-emp-email" class="form-control" value="${emp.email}" required />
            </div>
          </div>
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="edit-emp-pos" class="form-label">ตำแหน่งงาน *</label>
              <input type="text" id="edit-emp-pos" class="form-control" value="${emp.position}" required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="edit-emp-dept" class="form-label">สังกัดแผนก *</label>
              <select id="edit-emp-dept" class="form-control" required>
                ${HRData.orgStats.departments.map((d) => `<option value="${d.name}" ${emp.department === d.name ? 'selected' : ''}>${d.name}</option>`).join('')}
              </select>
            </div>
          </div>
        </div>
        <div class="grid-12">
          <div class="col-4">
            <div class="form-group">
              <label for="edit-emp-edu" class="form-label">วุฒิการศึกษา</label>
              <input type="text" id="edit-emp-edu" class="form-control" value="${emp.education || ''}" />
            </div>
          </div>
          <div class="col-4">
            <div class="form-group">
              <label for="edit-emp-status" class="form-label">สถานะการปฏิบัติงาน *</label>
              <select id="edit-emp-status" class="form-control">
                ${statusOptions.map((st) => `<option value="${st}" ${emp.status === st ? 'selected' : ''}>${st}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="col-4">
            <div class="form-group">
              <label for="edit-emp-workmode" class="form-label">รูปแบบปฏิบัติงาน *</label>
              <input type="text" id="edit-emp-workmode" class="form-control" value="${emp.workMode || ''}" placeholder="ระบุรูปแบบปฏิบัติงาน..." required />
            </div>
          </div>
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="edit-emp-salary" class="form-label">ฐานเงินเดือน (บาท) *</label>
              <input type="number" id="edit-emp-salary" class="form-control" min="10000" step="500" value="${emp.baseSalary}" required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="edit-emp-allowance" class="form-label">ค่าตำแหน่ง / เบี้ยขยัน (บาท)</label>
              <input type="number" id="edit-emp-allowance" class="form-control" min="0" step="100" value="${emp.allowance}" />
            </div>
          </div>
        </div>
        <div class="form-group">
          <label for="edit-emp-bank" class="form-label">บัญชีธนาคารรับเงินเดือน</label>
          <input type="text" id="edit-emp-bank" class="form-control" value="${emp.bankAccountMasked}" />
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">${Icons.check} บันทึกการแก้ไขข้อมูล</button>
        </div>
      </form>
    `);
  }

  // 3C. HR Delete Resigned Employee Modal (Only when Resignation is Approved)
  function openDeleteEmployeeModal(empId) {
    const role = getRoleConfig();
    const emp = HRData.employees.find((e) => e.id === empId);
    if (!role.permissions.canManageEmployees || !emp) return;

    if (!isApprovedResignation(emp)) {
      showToast('ไม่สามารถลบรายชื่อได้ เนื่องจากพนักงานยังไม่ได้ยื่นลาออกหรือยังไม่ได้รับอนุมัติการลาออก', 'warning');
      return;
    }

    openModal('ยืนยันการลบรายชื่อพนักงานที่อนุมัติการลาออกแล้ว', `
      <form id="confirm-delete-emp-form" data-emp-id="${emp.id}">
        <div style="background:var(--danger-soft); border:1px solid #E5C1C1; color:var(--danger); padding:14px 16px; border-radius:8px; margin-bottom:16px; font-size:13.8px;">
          <strong>ตรวจสอบสถานะการพ้นสภาพพนักงานเรียบร้อยแล้ว</strong>
          <p style="margin:4px 0 0; color:var(--text-primary);">พนักงานรายนี้ได้รับการอนุมัติคำร้องขอลาออกแล้ว ฝ่าย HR สามารถลบรายชื่อออกจากทะเบียนบุคลากรปัจจุบันได้</p>
        </div>
        <div style="background:var(--bg-subtle); border:1px solid var(--border); border-radius:8px; padding:12px 14px; margin-bottom:18px; font-size:13.8px;">
          <div>รหัสพนักงาน: <strong>${emp.id}</strong></div>
          <div>ชื่อ–นามสกุล: <strong>คุณ${emp.name}</strong></div>
          <div>ตำแหน่ง / แผนก: <strong>${emp.position} (${emp.department})</strong></div>
          <div>สถานะปัจจุบัน: <span class="badge badge-danger">${emp.status}</span></div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-danger">${Icons.trash} ยืนยันลบรายชื่อพนักงาน</button>
        </div>
      </form>
    `);
  }

  // 4. Performance Evaluation Scoring Modal
  function openEvaluateModal(empId) {
    const emp = HRData.employees.find((e) => e.id === empId) || HRData.employees[0];
    openModal(`ประเมินผลการปฏิบัติงาน: คุณ${emp.name}`, `
      <form id="evaluate-emp-form" data-emp-id="${emp.id}">
        <p style="margin-top:0; font-size:13.5px; color:var(--text-muted);">ปรับคะแนนสมรรถนะทั้ง 5 ด้าน (0–100) ระบบจะคำนวณเกรดและอัปเดตกราฟอัตโนมัติ</p>
        ${[
          ['quality', '1. คุณภาพและความแม่นยำของงาน', emp.competencies.quality],
          ['teamwork', '2. การทำงานร่วมกับผู้อื่นและการสื่อสาร', emp.competencies.teamwork],
          ['leadership', '3. ภาวะผู้นำและการแก้ไขปัญหา', emp.competencies.leadership],
          ['innovation', '4. ความคิดริเริ่มและนวัตกรรม', emp.competencies.innovation],
          ['punctuality', '5. วินัยและความตรงต่อเวลา', emp.competencies.punctuality]
        ].map(([key, label, val]) => `
          <div class="form-group">
            <label for="eval-${key}" class="form-label">${label} (คะแนนปัจจุบัน: ${val}%)</label>
            <input type="number" id="eval-${key}" name="${key}" class="form-control" min="50" max="100" value="${val}" required />
          </div>
        `).join('')}
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">บันทึกผลการประเมิน</button>
        </div>
      </form>
    `);
  }

  // 5. Open New Job Position Modal
  function openJobModal() {
    openModal('เปิดรับสมัครตำแหน่งงานใหม่ (Create Job Requisition)', `
      <form id="create-job-form">
        <div class="form-group">
          <label for="job-title-input" class="form-label">ชื่อตำแหน่งงานที่เปิดรับ *</label>
          <input type="text" id="job-title-input" class="form-control" placeholder="เช่น Cybersecurity Analyst" required />
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="job-dept-input" class="form-label">แผนกต้นสังกัด *</label>
              <select id="job-dept-input" class="form-control">
                ${HRData.orgStats.departments.map((d) => `<option value="${d.name}">${d.name}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="job-count-input" class="form-label">จำนวนอัตราที่เปิดรับ *</label>
              <input type="number" id="job-count-input" class="form-control" min="1" max="20" value="2" required />
            </div>
          </div>
        </div>
        <div class="form-group">
          <label for="job-salary-input" class="form-label">ช่วงเงินเดือนที่เสนอ *</label>
          <input type="text" id="job-salary-input" class="form-control" value="55,000 - 85,000 บาท" required />
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">เผยแพร่ตำแหน่งงานว่าง</button>
        </div>
      </form>
    `);
  }

  // 5B. Public Job Application Modal (Accessible from Login Screen)
  function openPublicJobApplyModal() {
    const jobs = HRData.jobPositions || [];
    openModal('สมัครงาน', `
      <form id="public-job-apply-form">
        <div class="form-group">
          <label for="apply-job-select" class="form-label">ตำแหน่ง</label>
          <select id="apply-job-select" class="form-control" required>
            ${jobs.map((job) => `<option value="${escapeHtml(job.id)}">${escapeHtml(job.title)} (${escapeHtml(job.department)})</option>`).join('')}
          </select>
        </div>
        <div class="form-group">
          <label for="apply-fullname-input" class="form-label">ชื่อ-นามสกุล</label>
          <input type="text" id="apply-fullname-input" class="form-control" placeholder="กรอกชื่อ-นามสกุล" required />
        </div>
        <div class="form-group">
          <label for="apply-phone-input" class="form-label">เบอร์โทร</label>
          <input type="tel" id="apply-phone-input" class="form-control" placeholder="กรอกเบอร์โทรศัพท์" required />
        </div>
        <div class="form-group">
          <label for="apply-email-input" class="form-label">อีเมล</label>
          <input type="email" id="apply-email-input" class="form-control" placeholder="กรอกอีเมล" required />
        </div>
        <div class="form-group">
          <label for="apply-exp-input" class="form-label">ประสบการณ์ (ปี)</label>
          <input type="number" id="apply-exp-input" class="form-control" min="0" max="60" value="0" required />
        </div>
        <div class="form-group">
          <label for="apply-edu-select" class="form-label">การศึกษา</label>
          <select id="apply-edu-select" class="form-control" required>
            <option value="ปริญญาตรี" selected>ปริญญาตรี</option>
            <option value="มัธยมศึกษาตอนปลาย / ปวช.">มัธยมศึกษาตอนปลาย / ปวช.</option>
            <option value="ปวส. / อนุปริญญา">ปวส. / อนุปริญญา</option>
            <option value="ปริญญาโท">ปริญญาโท</option>
            <option value="ปริญญาเอก">ปริญญาเอก</option>
            <option value="อื่นๆ">อื่นๆ</option>
          </select>
        </div>
        <div class="form-group">
          <label for="apply-intro-input" class="form-label">แนะนำตัว</label>
          <textarea id="apply-intro-input" class="form-control" placeholder="แนะนำตัวเอง ประสบการณ์ หรือทักษะที่โดดเด่น..."></textarea>
        </div>
        <div style="display:flex; justify-content:flex-start; gap:10px; margin-top:6px;">
          <button type="submit" class="btn btn-primary">บันทึก</button>
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
        </div>
      </form>
    `);
  }

  // 6. Create / Edit / Delete Announcement Modals
  function openAnnouncementModal() {
    openModal('สร้างประกาศข่าวสารภายในองค์กรใหม่', `
      <form id="create-ann-form">
        <div class="form-group">
          <label for="ann-title-input" class="form-label">หัวข้อประกาศ *</label>
          <input type="text" id="ann-title-input" class="form-control" placeholder="ระบุหัวข้อข่าวสารหรือนโยบาย..." required />
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="ann-cat-input" class="form-label">หมวดหมู่ประกาศ *</label>
              <select id="ann-cat-input" class="form-control">
                <option value="นโยบายองค์กร">นโยบายองค์กร</option>
                <option value="การประเมินผล">การประเมินผล</option>
                <option value="สวัสดิการพนักงาน">สวัสดิการพนักงาน</option>
                <option value="รับสมัครงานภายใน">รับสมัครงานภายใน</option>
                <option value="กิจกรรมภายใน">กิจกรรมภายใน</option>
              </select>
            </div>
          </div>
          <div class="col-6" style="display:flex; align-items:center; padding-top:12px;">
            <label class="checkbox-label">
              <input type="checkbox" id="ann-pinned-input" checked />
              <span>ปักหมุดเป็นประกาศสำคัญ</span>
            </label>
          </div>
        </div>
        <div class="form-group">
          <label for="ann-body-input" class="form-label">รายละเอียดประกาศ *</label>
          <textarea id="ann-body-input" class="form-control" placeholder="ระบุเนื้อหาประชาสัมพันธ์ถึงบุคลากร..." required></textarea>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">เผยแพร่ประกาศและแจ้งเตือน</button>
        </div>
      </form>
    `);
  }

  function openEditAnnouncementModal(annId) {
    const ann = HRData.announcements.find((a) => a.id === annId);
    if (!ann) return;
    const cats = ['นโยบายองค์กร', 'การประเมินผล', 'สวัสดิการพนักงาน', 'รับสมัครงานภายใน', 'กิจกรรมภายใน'];
    openModal(`แก้ไขข่าวสารและประกาศองค์กร (${ann.id})`, `
      <form id="edit-ann-form" data-ann-id="${ann.id}">
        <div class="form-group">
          <label for="edit-ann-title" class="form-label">หัวข้อประกาศ *</label>
          <input type="text" id="edit-ann-title" class="form-control" value="${ann.title}" required />
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="edit-ann-cat" class="form-label">หมวดหมู่ประกาศ *</label>
              <select id="edit-ann-cat" class="form-control">
                ${cats.map((c) => `<option value="${c}" ${ann.category === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
          </div>
          <div class="col-6" style="display:flex; align-items:center; padding-top:12px;">
            <label class="checkbox-label">
              <input type="checkbox" id="edit-ann-pinned" ${ann.pinned ? 'checked' : ''} />
              <span>ปักหมุดเป็นประกาศสำคัญ</span>
            </label>
          </div>
        </div>
        <div class="form-group">
          <label for="edit-ann-body" class="form-label">รายละเอียดประกาศ *</label>
          <textarea id="edit-ann-body" class="form-control" required>${ann.summary}</textarea>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">${Icons.check} บันทึกการแก้ไขประกาศ</button>
        </div>
      </form>
    `);
  }

  function openDeleteAnnouncementModal(annId) {
    const ann = HRData.announcements.find((a) => a.id === annId);
    if (!ann) return;
    openModal('ยืนยันการลบข่าวสารและประกาศองค์กร', `
      <form id="delete-ann-form" data-ann-id="${ann.id}">
        <p style="margin-top:0; color:var(--text-secondary);">คุณต้องการลบประกาศข่าวสารรายการนี้ออกจากระบบหรือไม่?</p>
        <div style="background:var(--bg-subtle); border:1px solid var(--border); border-radius:8px; padding:12px 14px; margin-bottom:18px;">
          <strong style="display:block; margin-bottom:4px;">${ann.title}</strong>
          <span style="font-size:12.5px; color:var(--text-muted);">หมวดหมู่: ${ann.category} • เผยแพร่เมื่อ ${ann.date}</span>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-danger">${Icons.trash} ยืนยันลบประกาศ</button>
        </div>
      </form>
    `);
  }

  // 6B. HR Edit Employee Payroll & Deductions Modal
  function openEditPayrollModal(empId) {
    const role = getRoleConfig();
    if (!role.permissions.canManagePayrollIndividual) return;
    const emp = HRData.employees.find((e) => e.id === empId) || getCurrentUserEmployee();

    openModal(`แก้ไขข้อมูลเงินเดือนและรายการหัก (HR) — คุณ${emp.name}`, `
      <form id="edit-payroll-form" data-emp-id="${emp.id}">
        <div style="background:var(--bg-subtle); border:1px solid var(--border); border-radius:8px; padding:10px 14px; margin-bottom:16px; font-size:13.5px;">
          รหัสพนักงาน: <strong>${emp.id}</strong> • ตำแหน่ง: <strong>${emp.position}</strong> (${emp.department})
        </div>
        <h3 style="margin:0 0 10px; font-size:14.5px; color:var(--success);">หมวดที่ 1: รายได้ (Earnings)</h3>
        <div class="grid-12">
          <div class="col-4">
            <div class="form-group">
              <label for="pay-base-input" class="form-label">เงินเดือนพื้นฐาน (บาท) *</label>
              <input type="number" id="pay-base-input" class="form-control" min="0" step="100" value="${emp.baseSalary}" required />
            </div>
          </div>
          <div class="col-4">
            <div class="form-group">
              <label for="pay-allow-input" class="form-label">ค่าตำแหน่ง/เบี้ยขยัน (บาท)</label>
              <input type="number" id="pay-allow-input" class="form-control" min="0" step="100" value="${emp.allowance}" required />
            </div>
          </div>
          <div class="col-4">
            <div class="form-group">
              <label for="pay-ot-input" class="form-label">ค่าล่วงเวลา OT (บาท)</label>
              <input type="number" id="pay-ot-input" class="form-control" min="0" step="50" value="${emp.otPay}" required />
            </div>
          </div>
        </div>

        <h3 style="margin:4px 0 10px; font-size:14.5px; color:var(--danger);">หมวดที่ 2: รายการหัก (Deductions)</h3>
        <div class="grid-12">
          <div class="col-4">
            <div class="form-group">
              <label for="pay-sso-input" class="form-label">ประกันสังคม (บาท)</label>
              <input type="number" id="pay-sso-input" class="form-control" min="0" step="10" value="${emp.socialSecurity}" required />
            </div>
          </div>
          <div class="col-4">
            <div class="form-group">
              <label for="pay-pvd-input" class="form-label">กองทุน PVD (บาท)</label>
              <input type="number" id="pay-pvd-input" class="form-control" min="0" step="50" value="${emp.pvdDeduction}" required />
            </div>
          </div>
          <div class="col-4">
            <div class="form-group">
              <label for="pay-tax-input" class="form-label">ภาษีหัก ณ ที่จ่าย (บาท)</label>
              <input type="number" id="pay-tax-input" class="form-control" min="0" step="50" value="${emp.taxDeduction}" required />
            </div>
          </div>
        </div>

        <div class="form-group">
          <label for="pay-bank-input" class="form-label">บัญชีธนาคารสำหรับโอนเงินเดือน</label>
          <input type="text" id="pay-bank-input" class="form-control" value="${emp.bankAccountMasked}" required />
        </div>

        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">${Icons.check} บันทึกข้อมูลเงินเดือน</button>
        </div>
      </form>
    `);
  }

  // 6C. HR Add / Edit / Delete Employee Benefits Modal
  function openBenefitFormModal(benefitIdx) {
    const role = getRoleConfig();
    if (!role.permissions.canManagePayrollIndividual) return;
    const isEdit = benefitIdx !== undefined && benefitIdx !== null;
    const item = isEdit ? HRData.benefitsCatalog[benefitIdx] : {
      category: 'สวัสดิการพนักงาน',
      title: '',
      coverage: '',
      remaining: '',
      badge: 'คุ้มครองปกติ'
    };
    if (!item) return;

    openModal(isEdit ? 'แก้ไขรายการสวัสดิการพนักงาน (HR)' : 'เพิ่มรายการสวัสดิการพนักงานใหม่ (HR)', `
      <form id="benefit-form" data-benefit-idx="${isEdit ? benefitIdx : ''}">
        <div class="grid-12">
          <div class="col-7">
            <div class="form-group">
              <label for="ben-cat-input" class="form-label">หมวดหมู่สวัสดิการ *</label>
              <input type="text" id="ben-cat-input" class="form-control" value="${item.category}" placeholder="เช่น สุขภาพและการรักษาพยาบาล" required />
            </div>
          </div>
          <div class="col-5">
            <div class="form-group">
              <label for="ben-badge-input" class="form-label">ป้ายสถานะ *</label>
              <input type="text" id="ben-badge-input" class="form-control" value="${item.badge}" placeholder="เช่น คุ้มครองปกติ" required />
            </div>
          </div>
        </div>
        <div class="form-group">
          <label for="ben-title-input" class="form-label">ชื่อสิทธิประโยชน์ / สวัสดิการ *</label>
          <input type="text" id="ben-title-input" class="form-control" value="${item.title}" placeholder="เช่น ค่าเดินทางและค่าโทรศัพท์รายเดือน" required />
        </div>
        <div class="form-group">
          <label for="ben-cov-input" class="form-label">รายละเอียดวงเงินและเงื่อนไขความคุ้มครอง *</label>
          <textarea id="ben-cov-input" class="form-control" placeholder="ระบุเงื่อนไขและวงเงิน..." required>${item.coverage}</textarea>
        </div>
        <div class="form-group">
          <label for="ben-rem-input" class="form-label">ข้อความแสดงสิทธิ์/วงเงินคงเหลือ *</label>
          <input type="text" id="ben-rem-input" class="form-control" value="${item.remaining}" placeholder="เช่น คงเหลือวงเงิน 5,000 บาท/ปี" required />
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">${Icons.check} บันทึกสวัสดิการ</button>
        </div>
      </form>
    `);
  }

  // 6D. Self-Profile Edit Modal for ALL Employees (With Avatar Upload, Editable Work Mode, and Read-Only Email)
  function openEditSelfProfileModal() {
    const me = getCurrentUserEmployee();
    state.tempSelfAvatarUrl = me.avatarUrl || '';
    openModal(`แก้ไขโปรไฟล์ส่วนตัวของฉัน — คุณ${me.name} (${me.id})`, `
      <form id="edit-contact-form">
        <div style="display:flex; align-items:center; gap:16px; padding:12px 14px; background:var(--bg-subtle); border:1px solid var(--border); border-radius:8px; margin-bottom:16px; flex-wrap:wrap;">
          <div id="self-avatar-preview-wrap">
            ${renderAvatarHtml(me, 'emp-avatar', 'width:68px; height:68px; font-size:21px;')}
          </div>
          <div style="flex:1; min-width:200px;">
            <strong style="display:block; font-size:13.8px; margin-bottom:4px;">รูปโปรไฟล์ส่วนตัว</strong>
            <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
              <label for="self-avatar-input" class="btn btn-outline btn-sm" style="cursor:pointer;">
                เลือกรูปภาพใหม่...
              </label>
              <input type="file" id="self-avatar-input" accept="image/*" class="sr-only" />
              <button type="button" class="btn btn-ghost btn-sm" id="clear-self-avatar-btn" style="color:var(--danger);">
                ลบรูปภาพ (ใช้ตัวอักษรย่อ)
              </button>
            </div>
          </div>
        </div>

        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="self-name-input" class="form-label">ชื่อ–นามสกุล *</label>
              <input type="text" id="self-name-input" class="form-control" value="${me.name}" required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="self-nid-input" class="form-label">เลขประจำตัวประชาชน (13 หลัก) *</label>
              <input type="text" id="self-nid-input" class="form-control" value="${me.nationalId || me.nationalIdMasked}" maxlength="17" required />
            </div>
          </div>
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="self-phone-input" class="form-label">เบอร์โทรศัพท์มือถือ *</label>
              <input type="tel" id="self-phone-input" class="form-control" value="${me.phone}" required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="self-email-input" class="form-label">อีเมลองค์กร (ไม่สามารถแก้ไขได้)</label>
              <input type="email" id="self-email-input" class="form-control" value="${me.email}" readonly disabled style="background:var(--bg-subtle); color:var(--text-muted); cursor:not-allowed;" />
            </div>
          </div>
        </div>
        <div class="form-group">
          <label for="self-edu-input" class="form-label">วุฒิการศึกษา / ความเชี่ยวชาญ</label>
          <input type="text" id="self-edu-input" class="form-control" value="${me.education || ''}" />
        </div>
        <div class="grid-12">
          <div class="col-6">
            <div class="form-group">
              <label for="self-mode-input" class="form-label">รูปแบบการปฏิบัติงานหลัก *</label>
              <input type="text" id="self-mode-input" class="form-control" value="${me.workMode}" placeholder="ระบุรูปแบบปฏิบัติงาน..." required />
            </div>
          </div>
          <div class="col-6">
            <div class="form-group">
              <label for="self-bank-input" class="form-label">บัญชีธนาคารรับเงินเดือน</label>
              <input type="text" id="self-bank-input" class="form-control" value="${me.bankAccountMasked}" />
            </div>
          </div>
        </div>
        <div style="display:flex; justify-content:flex-end; gap:10px;">
          <button type="button" class="btn btn-outline" data-close-modal="1">ยกเลิก</button>
          <button type="submit" class="btn btn-primary">${Icons.check} บันทึกโปรไฟล์ส่วนตัว</button>
        </div>
      </form>
    `);
  }

  // 7. Digital e-Payslip Modal
  function openPayslipModal() {
    if (!state.securityUnlocked) {
      openSecurityPinModal();
      return;
    }
    const role = getRoleConfig();
    const me = getCurrentUserEmployee();
    const emp = role.permissions.canManagePayrollIndividual
      ? (HRData.employees.find((e) => e.id === state.payrollSelectedEmpId) || me)
      : me;
    const totalIncome = emp.baseSalary + emp.allowance + emp.otPay;
    const totalDeduct = emp.socialSecurity + emp.pvdDeduction + emp.taxDeduction;
    const netPay = totalIncome - totalDeduct;

    openModal(`ใบแจ้งเงินเดือนอิเล็กทรอนิกส์ (e-Payslip) — คุณ${emp.name}`, `
      <div style="border:1px solid var(--border-strong); border-radius:8px; padding:18px; background:#fff;">
        <div style="display:flex; justify-content:space-between; border-bottom:2px solid #1B4D3E; padding-bottom:12px; margin-bottom:14px; flex-wrap:wrap; gap:8px;">
          <div>
            <strong style="font-size:16.5px; color:#181C1A;">บริษัท สมาร์ทเทค เอ็นเตอร์ไพรส์ จำกัด (มหาชน)</strong>
            <div style="font-size:12.5px; color:var(--text-muted);">ใบแจ้งเงินเดือนอิเล็กทรอนิกส์ (Confidential Payslip) • งวดเดือน ธันวาคม 2569</div>
          </div>
          <div style="text-align:right; font-size:13px;">
            <div>รหัสพนักงาน: <strong>${emp.id}</strong></div>
            <div>แผนก: <strong>${emp.department}</strong></div>
          </div>
        </div>
        <div class="grid-12" style="font-size:13.8px;">
          <div class="col-6">
            <strong style="color:var(--success);">รายการได้ (Earnings)</strong>
            <div style="display:flex;justify-content:space-between;margin-top:8px;"><span>เงินเดือนพื้นฐาน</span><span>${formatCurrency(emp.baseSalary)}</span></div>
            <div style="display:flex;justify-content:space-between;margin-top:6px;"><span>ค่าตำแหน่ง/เบี้ยขยัน</span><span>${formatCurrency(emp.allowance)}</span></div>
            <div style="display:flex;justify-content:space-between;margin-top:6px;"><span>ค่าล่วงเวลา (OT)</span><span>${formatCurrency(emp.otPay)}</span></div>
          </div>
          <div class="col-6">
            <strong style="color:var(--danger);">รายการหัก (Deductions)</strong>
            <div style="display:flex;justify-content:space-between;margin-top:8px;"><span>ประกันสังคม</span><span>${formatCurrency(emp.socialSecurity)}</span></div>
            <div style="display:flex;justify-content:space-between;margin-top:6px;"><span>กองทุนสำรองเลี้ยงชีพ (PVD)</span><span>${formatCurrency(emp.pvdDeduction)}</span></div>
            <div style="display:flex;justify-content:space-between;margin-top:6px;"><span>ภาษีหัก ณ ที่จ่าย</span><span>${formatCurrency(emp.taxDeduction)}</span></div>
          </div>
        </div>
        <div style="margin-top:16px; padding:12px 16px; background:var(--primary-soft); border:1px solid var(--primary-border); border-radius:8px; display:flex; justify-content:space-between; align-items:center;">
          <strong>เงินได้สุทธิโอนเข้าบัญชี (${emp.bankAccountMasked})</strong>
          <strong style="font-size:21px; color:var(--primary);">${formatCurrency(netPay)}</strong>
        </div>
      </div>
      <div style="display:flex; justify-content:flex-end; gap:10px; margin-top:16px;">
        <button type="button" class="btn btn-outline" data-close-modal="1">ปิดหน้าต่าง</button>
        <button type="button" class="btn btn-primary" onclick="window.print()">พิมพ์ / บันทึก PDF</button>
      </div>
    `);
  }

  // 8. UI/UX Design Blueprint Modal (Phase 1, Phase 2, Phase 3 Presentation Guide)
  function openUxSpecModal() {
    openModal('สรุปโครงสร้างการออกแบบ UI/UX — SmartHR Manager (กลุ่มที่ 10)', `
      <div style="display:grid; gap:16px; font-size:14px;">
        <div style="background:#eff6ff; border:1px solid #bfdbfe; border-radius:12px; padding:16px;">
          <h3 style="margin:0 0 8px; color:#1e3a8a;">Phase 1: Content Strategy & Information Architecture</h3>
          <ul style="margin:0; padding-left:20px; display:grid; gap:6px;">
            <li><strong>Content Hierarchy (ลำดับความสำคัญข้อมูลหลัก):</strong> จัดเรียงเมนูและโครงสร้างข้อมูลตามลำดับ <code>Dashboard → Employee → Attendance → Leave → Payroll → Performance</code> ตามด้วย Recruitment, Announcements และ Reports</li>
            <li><strong>Visual Hierarchy:</strong> ใช้ KPI Cards 4 ตัวชี้วัดหลักขนาดใหญ่ด้านบนสุด (พนักงานทั้งหมด 248 คน, มาปฏิบัติงาน 229 คน, ลางาน 14 คน, ตำแหน่งว่าง 12 อัตรา) ตามด้วยกราฟและรายการ Action ด่วน</li>
            <li><strong>Content Grouping:</strong> แยกข้อมูลโปรไฟล์เป็น Card Layout (รูป, ชื่อ, ตำแหน่ง, แผนก, สถานะ) และจัดกลุ่มเงินเดือนเป็น 3 หมวดชัดเจน (รายได้ / รายการหัก / เงินได้สุทธิ + สวัสดิการ)</li>
          </ul>
        </div>

        <div style="background:#f0fdf4; border:1px solid #bbf7d0; border-radius:12px; padding:16px;">
          <h3 style="margin:0 0 8px; color:#065f46;">Phase 2: Application Structure & Responsive Layout</h3>
          <ul style="margin:0; padding-left:20px; display:grid; gap:6px;">
            <li><strong>Navigation Structure:</strong> Left Sidebar Navigation สำหรับผู้บริหาร/HR/หัวหน้างาน + Breadcrumb + Notification Center มุมขวาบน + Bottom Navigation Bar 5 ปุ่มหลักบนโทรศัพท์มือถือ</li>
            <li><strong>Layout Grid System:</strong> ระบบตาราง <strong>12-Column Responsive CSS Grid</strong> (สามารถกดปุ่ม <em>12-Col Grid</em> บนแถบด้านบนเพื่อแสดงเส้น Grid ขณะนำเสนออาจารย์ได้)</li>
            <li><strong>Responsive Breakpoints:</strong> Desktop (<code>&gt;1120px</code> 12 คอลัมน์), Tablet (<code>681–920px</code> Drawer Sidebar), Mobile ESS (<code>&le;680px</code> 1 คอลัมน์ + แถบนำทางล่างสำหรับพนักงานกดดูวันลา/ลงเวลา/สลิปเงินเดือน)</li>
          </ul>
        </div>

        <div style="background:#fefce8; border:1px solid #fde68a; border-radius:12px; padding:16px;">
          <h3 style="margin:0 0 8px; color:#92400e;">Phase 3: RBAC (4 บทบาทผู้ใช้งาน) & Security Controls</h3>
          <ul style="margin:0; padding-left:20px; display:grid; gap:6px;">
            <li><strong>ผู้บริหาร (Executive):</strong> ดูภาพรวมกำลังคน งบประมาณทุกแผนก รายงานทรัพยากรมนุษย์ และประกาศนโยบาย</li>
            <li><strong>ฝ่าย HR (HR Admin):</strong> จัดการประวัติพนักงาน เพิ่มบุคลากร อนุมัติใบลา บริหารเงินเดือน/สวัสดิการ และเปิดรับสมัครงาน</li>
            <li><strong>หัวหน้างาน (Manager):</strong> ดูข้อมูลสมาชิกในแผนก อนุมัติวันลาออนไลน์ผ่าน Approval Workflow และประเมินคะแนน KPI ทีม</li>
            <li><strong>พนักงาน (Employee):</strong> ลงเวลาเข้า-ออกงาน ยื่นใบลา ตรวจสอบข้อมูลตนเอง และปลดล็อกรหัส PIN (<code>1234</code>) เพื่อดูเงินเดือนผ่านมือถือ</li>
          </ul>
        </div>
      </div>
      <div style="display:flex; justify-content:flex-end; margin-top:16px;">
        <button type="button" class="btn btn-primary" data-close-modal="1">เข้าใจแล้ว ปิดหน้าต่าง</button>
      </div>
    `, true);
  }

  /* ==========================================================================
     Actions & Live Clock
     ========================================================================== */
  function startLiveClock() {
    const update = () => {
      const el = document.getElementById('live-clock-text');
      if (!el) return;
      const now = new Date();
      el.textContent = now.toLocaleTimeString('th-TH', { hour12: false });
    };
    update();
    clockTimer = setInterval(update, 1000);
  }

  function handleApproveLeave(leaveId, isApproved) {
    const req = HRData.leaveRequests.find((r) => r.id === leaveId);
    if (!req) return;
    const role = getRoleConfig();
    req.status = isApproved ? 'อนุมัติแล้ว' : 'ไม่อนุมัติ';
    req.statusType = isApproved ? 'success' : 'danger';
    req.step = isApproved ? 3 : 0;
    req.approverNote = `${isApproved ? 'อนุมัติ' : 'ไม่อนุมัติ'}ผ่านระบบออนไลน์โดย ${role.name}`;

    const isResig = Boolean(req.isResignation || req.leaveType.includes('ขอลาออก'));
    let resignedEmp = null;
    if (isResig && isApproved) {
      const targetEmp = HRData.employees.find((e) => e.id === req.empId);
      if (targetEmp) {
        targetEmp.status = 'ลาออก (อนุมัติแล้ว)';
        targetEmp.statusType = 'danger';
        targetEmp.workMode = 'พ้นสภาพพนักงาน (อนุมัติลาออกแล้ว)';
        targetEmp.resignationApproved = true;
        resignedEmp = targetEmp;
      }
      req.approverNote += ' — ฝ่าย HR สามารถดำเนินการลบรายชื่อพนักงานออกจากทะเบียนได้';
    }

    const newNotif = {
      id: 'N-' + Date.now(),
      category: 'leave',
      title: `ผลการพิจารณาคำร้อง ${req.id}: ${req.status}`,
      desc: isResig
        ? `คำร้องขอลาออกของ คุณ${req.empName} ได้รับการ${req.status}แล้ว`
        : `คำร้องของ คุณ${req.empName} (${req.days} วัน) ได้รับการ${req.status}แล้ว`,
      time: 'เมื่อสักครู่',
      unread: true,
      targetView: isResig && isApproved ? 'employees' : 'leave'
    };
    HRData.notifications.unshift(newNotif);

    persistState();
    runCloudSync(async (fb) => {
      await fb.saveLeaveRequest(req, true);
      if (resignedEmp) {
        await fb.saveEmployee(resignedEmp, 'profile');
      }
      await fb.saveNotification(newNotif, false);
    });
    renderShell();
    renderMainView();
    showToast(
      isResig && isApproved
        ? `อนุมัติการลาออกของคุณ${req.empName} แล้ว — ฝ่าย HR สามารถลบรายชื่อได้ในหน้าข้อมูลบุคลากร`
        : `${req.status}คำร้อง ${req.id} ของคุณ${req.empName} เรียบร้อยแล้ว`,
      isApproved ? 'success' : 'warning'
    );
  }

  function exportHrCsvReport() {
    const headers = ['รหัสพนักงาน', 'ชื่อ-นามสกุล', 'ตำแหน่ง', 'แผนก', 'สถานะ', 'คะแนน KPI', 'เกรด'];
    const rows = HRData.employees.map((e) => [e.id, e.name, e.position, e.department, e.status, e.kpiScore, e.grade]);
    const csvContent = '\uFEFF' + [headers, ...rows].map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'SmartHR_Workforce_Report_2569.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('ส่งออกไฟล์รายงาน SmartHR_Workforce_Report_2569.csv สำเร็จ');
  }

  function openMobileSidebar() {
    document.getElementById('sidebar').classList.add('open');
    document.getElementById('sidebar-backdrop').classList.remove('hidden');
  }

  function closeMobileSidebar() {
    document.getElementById('sidebar').classList.remove('open');
    document.getElementById('sidebar-backdrop').classList.add('hidden');
  }

  /* ==========================================================================
     Demo Authentication Controller (Login / 1-Click Role Login / Logout)
     ========================================================================== */
  const DEMO_ACCOUNTS = {
    executive: { role: 'executive', email: 'thanakorn.w@smarthr.co.th', empId: 'EMP-001' },
    hr: { role: 'hr', email: 'pimchanok.s@smarthr.co.th', empId: 'EMP-002' },
    manager: { role: 'manager', email: 'kittipong.c@smarthr.co.th', empId: 'EMP-003' },
    employee: { role: 'employee', email: 'natthida.w@smarthr.co.th', empId: 'EMP-004' }
  };

  function syncAuthVisibility() {
    const loginScreen = document.getElementById('login-screen');
    const appShell = document.getElementById('app-shell');
    const mobileNav = document.getElementById('mobile-bottom-nav');

    if (state.isAuthenticated) {
      loginScreen.classList.add('hidden');
      appShell.classList.remove('hidden');
      mobileNav.classList.remove('hidden');
      const roleSelect = document.getElementById('role-select');
      if (roleSelect) roleSelect.value = state.currentRole;
      renderShell();
      renderMainView();
    } else {
      if (clockTimer) {
        clearInterval(clockTimer);
        clockTimer = null;
      }
      appShell.classList.add('hidden');
      mobileNav.classList.add('hidden');
      loginScreen.classList.remove('hidden');
    }
  }

  function performLogin(roleKey, remember = true, customEmp) {
    state.isAuthenticated = true;
    state.currentRole = roleKey;
    state.securityUnlocked = false;
    state.currentView = 'dashboard';

    if (customEmp) {
      HRData.roles[roleKey].userEmpId = customEmp.id;
      HRData.roles[roleKey].name = 'คุณ' + customEmp.name;
      HRData.roles[roleKey].position = customEmp.position;
      HRData.roles[roleKey].department = customEmp.department;
      HRData.roles[roleKey].initials = customEmp.initials;
      HRData.roles[roleKey].avatarBg = customEmp.avatarColor;
    } else {
      const defaults = {
        executive: { id: 'EMP-001', name: 'คุณธนากร วัฒนศิริ', pos: 'Chief Executive Officer (CEO)', dept: 'บริหารจัดการองค์กร', init: 'ธว', bg: '#2C3E35' },
        hr: { id: 'EMP-002', name: 'คุณพิมพ์ชนก สุขสวัสดิ์', pos: 'HR Director', dept: 'ทรัพยากรมนุษย์ (HR)', init: 'พส', bg: '#1B4D3E' },
        manager: { id: 'EMP-003', name: 'คุณกิตติพงศ์ เจริญผล', pos: 'Engineering Manager', dept: 'เทคโนโลยีและผลิตภัณฑ์', init: 'กจ', bg: '#3D525C' },
        employee: { id: 'EMP-004', name: 'คุณณัฐธิดา วงศ์สว่าง', pos: 'Senior UX/UI Designer', dept: 'เทคโนโลยีและผลิตภัณฑ์', init: 'ณว', bg: '#7A4E2D' }
      }[roleKey];
      if (defaults) {
        const liveEmp = HRData.employees.find((e) => e.id === defaults.id);
        HRData.roles[roleKey].userEmpId = defaults.id;
        HRData.roles[roleKey].name = liveEmp ? 'คุณ' + liveEmp.name : defaults.name;
        HRData.roles[roleKey].position = liveEmp ? liveEmp.position : defaults.pos;
        HRData.roles[roleKey].department = liveEmp ? liveEmp.department : defaults.dept;
        HRData.roles[roleKey].initials = liveEmp ? liveEmp.initials : defaults.init;
        HRData.roles[roleKey].avatarBg = liveEmp ? liveEmp.avatarColor : defaults.bg;
      }
    }

    const role = getRoleConfig();
    state.selectedEmpId = role.userEmpId;
    state.perfSelectedEmpId = role.userEmpId;
    state.payrollSelectedEmpId = role.userEmpId;

    try {
      if (remember) {
        sessionStorage.setItem('smarthr_demo_role', roleKey);
      } else {
        sessionStorage.removeItem('smarthr_demo_role');
      }
    } catch (_) {}

    const errBox = document.getElementById('login-error-alert');
    if (errBox) errBox.classList.add('hidden');

    syncAuthVisibility();
    syncFromServerNow(true);
    showToast(`เข้าสู่ระบบสำเร็จ: ${role.name} (${role.roleLabel})`);
  }

  function performLogout() {
    state.isAuthenticated = false;
    state.securityUnlocked = false;
    closeMobileSidebar();
    closeModal();
    try {
      sessionStorage.removeItem('smarthr_demo_role');
    } catch (_) {}
    syncAuthVisibility();
    showToast('ออกจากระบบเรียบร้อยแล้ว สามารถเลือกบัญชี Demo อื่นเพื่อทดสอบต่อได้');
  }

  /* ==========================================================================
     Global Event Delegation
     ========================================================================== */
  function bindEvents() {
    // Role Switcher (RBAC)
    document.getElementById('role-select').addEventListener('change', (e) => {
      state.currentRole = e.target.value;
      state.securityUnlocked = false; // Re-lock sensitive payroll data on role change!
      const role = getRoleConfig();
      state.selectedEmpId = role.userEmpId;
      state.perfSelectedEmpId = role.userEmpId;
      state.payrollSelectedEmpId = role.userEmpId;
      if (!role.allowedNav.includes(state.currentView)) {
        state.currentView = 'dashboard';
      }
      renderShell();
      renderMainView();
      showToast(`สลับบทบาทเป็น "${role.roleLabel}" ตามสิทธิ์ RBAC แล้ว`);
    });

    // Mobile Sidebar Drawer
    document.getElementById('open-sidebar-btn').addEventListener('click', openMobileSidebar);
    document.getElementById('close-sidebar-btn').addEventListener('click', closeMobileSidebar);
    document.getElementById('sidebar-backdrop').addEventListener('click', closeMobileSidebar);

    // Notification Center
    const notifBtn = document.getElementById('notif-btn');
    const notifPanel = document.getElementById('notif-panel');
    notifBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const willOpen = notifPanel.classList.contains('hidden');
      notifPanel.classList.toggle('hidden', !willOpen);
      notifBtn.setAttribute('aria-expanded', String(willOpen));
    });

    document.getElementById('mark-all-read-btn').addEventListener('click', () => {
      const changed = [];
      HRData.notifications.forEach((n) => {
        if (n.unread) {
          n.unread = false;
          changed.push(n);
        }
      });
      persistState();
      if (changed.length > 0) {
        runCloudSync(async (fb) => {
          for (const item of changed) {
            await fb.saveNotification(item, true);
          }
        });
      }
      renderNotifications();
      showToast('ทำเครื่องหมายว่าอ่านการแจ้งเตือนทั้งหมดแล้ว');
    });

    document.querySelectorAll('.notif-tab').forEach((tab) => {
      tab.addEventListener('click', (e) => {
        document.querySelectorAll('.notif-tab').forEach((t) => t.classList.remove('active'));
        e.currentTarget.classList.add('active');
        state.notifFilter = e.currentTarget.dataset.filter;
        renderNotifications();
      });
    });

    // Close modal & Escape key handling
    document.getElementById('modal-close-btn').addEventListener('click', closeModal);
    document.getElementById('modal-backdrop').addEventListener('click', (e) => {
      if (e.target.id === 'modal-backdrop') closeModal();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeModal();
        notifPanel.classList.add('hidden');
        notifBtn.setAttribute('aria-expanded', 'false');
      }
    });

    // Delegated Clicks inside Document
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.notification-wrapper')) {
        notifPanel.classList.add('hidden');
        notifBtn.setAttribute('aria-expanded', 'false');
      }

      const navBtn = e.target.closest('[data-nav]');
      if (navBtn) {
        navigateTo(navBtn.dataset.nav);
        return;
      }

      const gotoBtn = e.target.closest('[data-goto]');
      if (gotoBtn) {
        navigateTo(gotoBtn.dataset.goto);
        return;
      }

      const profileBtn = e.target.closest('[data-open-profile]');
      if (profileBtn) {
        state.profileTab = 'personal';
        navigateTo('profile', profileBtn.dataset.openProfile);
        return;
      }

      const editEmpBtn = e.target.closest('[data-edit-emp]');
      if (editEmpBtn) {
        openEditEmployeeModal(editEmpBtn.dataset.editEmp);
        return;
      }

      const deleteEmpBtn = e.target.closest('[data-delete-emp]');
      if (deleteEmpBtn) {
        openDeleteEmployeeModal(deleteEmpBtn.dataset.deleteEmp);
        return;
      }

      const editAnnBtn = e.target.closest('[data-edit-ann]');
      if (editAnnBtn) {
        openEditAnnouncementModal(editAnnBtn.dataset.editAnn);
        return;
      }

      const deleteAnnBtn = e.target.closest('[data-delete-ann]');
      if (deleteAnnBtn) {
        openDeleteAnnouncementModal(deleteAnnBtn.dataset.deleteAnn);
        return;
      }

      const editPayrollBtn = e.target.closest('[data-edit-payroll]');
      if (editPayrollBtn) {
        openEditPayrollModal(editPayrollBtn.dataset.editPayroll);
        return;
      }

      const selectPerfEmpBtn = e.target.closest('[data-select-perf-emp]');
      if (selectPerfEmpBtn) {
        state.perfSelectedEmpId = selectPerfEmpBtn.dataset.selectPerfEmp;
        renderMainView();
        window.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }

      if (e.target.id === 'clear-self-avatar-btn') {
        state.tempSelfAvatarUrl = '';
        const me = getCurrentUserEmployee();
        const preview = document.getElementById('self-avatar-preview-wrap');
        if (preview) {
          preview.innerHTML = renderAvatarHtml({ ...me, avatarUrl: '' }, 'emp-avatar', 'width:68px; height:68px; font-size:21px;');
        }
        return;
      }

      const editBenefitBtn = e.target.closest('[data-edit-benefit]');
      if (editBenefitBtn) {
        openBenefitFormModal(Number(editBenefitBtn.dataset.editBenefit));
        return;
      }

      const deleteBenefitBtn = e.target.closest('[data-delete-benefit]');
      if (deleteBenefitBtn) {
        const idx = Number(deleteBenefitBtn.dataset.deleteBenefit);
        const item = HRData.benefitsCatalog[idx];
        if (item) {
          HRData.benefitsCatalog.splice(idx, 1);
          persistState();
          if (item.id) {
            runCloudSync((fb) => fb.deleteBenefit(item.id));
          }
          renderMainView();
          showToast(`ลบรายการสวัสดิการ "${item.title}" เรียบร้อยแล้ว`, 'warning');
        }
        return;
      }

      const profileTabBtn = e.target.closest('[data-profile-tab]');
      if (profileTabBtn) {
        state.profileTab = profileTabBtn.dataset.profileTab;
        renderMainView();
        return;
      }

      const notifItem = e.target.closest('[data-notif-id]');
      if (notifItem) {
        const item = HRData.notifications.find((n) => n.id === notifItem.dataset.notifId);
        if (item && item.unread) {
          item.unread = false;
          persistState();
          runCloudSync((fb) => fb.saveNotification(item, true));
        }
        notifPanel.classList.add('hidden');
        navigateTo(notifItem.dataset.targetView || 'dashboard');
        return;
      }

      const leaveFilterBtn = e.target.closest('[data-leave-filter]');
      if (leaveFilterBtn) {
        state.leaveStatusFilter = leaveFilterBtn.dataset.leaveFilter;
        renderMainView();
        return;
      }

      const approveBtn = e.target.closest('[data-approve-leave]');
      if (approveBtn) {
        handleApproveLeave(approveBtn.dataset.approveLeave, true);
        return;
      }

      const rejectBtn = e.target.closest('[data-reject-leave]');
      if (rejectBtn) {
        handleApproveLeave(rejectBtn.dataset.rejectLeave, false);
        return;
      }

      if (e.target.closest('[data-close-modal]')) {
        closeModal();
        return;
      }

      const actionEl = e.target.closest('[data-action]');
      if (actionEl) {
        const act = actionEl.dataset.action;
        if (act === 'logout') {
          performLogout();
          return;
        } else if (act === 'toggle-security-pin') {
          if (state.securityUnlocked) {
            state.securityUnlocked = false;
            renderShell();
            renderMainView();
            showToast('ล็อกการแสดงผลข้อมูลเงินเดือนและข้อมูลส่วนบุคคลแล้ว');
          } else {
            openSecurityPinModal();
          }
        } else if (act === 'open-leave-modal') {
          openLeaveRequestModal();
        } else if (act === 'open-add-employee') {
          openAddEmployeeModal();
        } else if (act === 'open-payslip-modal') {
          openPayslipModal();
        } else if (act === 'open-evaluate-modal') {
          openEvaluateModal(actionEl.dataset.empId);
        } else if (act === 'open-job-modal') {
          openJobModal();
        } else if (act === 'open-public-apply') {
          openPublicJobApplyModal();
        } else if (act === 'open-ann-modal') {
          openAnnouncementModal();
        } else if (act === 'open-add-benefit') {
          openBenefitFormModal(null);
        } else if (act === 'export-csv') {
          exportHrCsvReport();
        } else if (act === 'clock-in' || act === 'clock-out' || act === 'quick-clock' || act === 'reset-today-clock') {
          const me = getCurrentUserEmployee();
          const existingTodayLog = getTodayAttendanceForEmp(me.id);

          if (act === 'reset-today-clock') {
            const idx = HRData.attendanceLogs.findIndex((l) => l.empId === me.id && l.date === TODAY_DATE_LABEL && l.checkIn !== '-');
            let removedLog = null;
            if (idx !== -1) {
              removedLog = HRData.attendanceLogs.splice(idx, 1)[0];
            }
            persistState();
            if (removedLog && removedLog.id) {
              runCloudSync((fb) => fb.deleteAttendanceLog(removedLog.id));
            }
            renderMainView();
            showToast('รีเซ็ตสถานะการลงเวลาของวันนี้แล้ว สามารถกดลงเวลาเข้างานใหม่ได้');
            return;
          }

          if ((act === 'clock-in' || act === 'quick-clock') && !existingTodayLog) {
            const now = new Date();
            const nowStr = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
            const isAfterNine = now.getHours() > 9 || (now.getHours() === 9 && now.getMinutes() > 0);
            const newLog = {
              id: 'ATT-' + Date.now(),
              empId: me.id,
              name: me.name,
              department: me.department,
              date: TODAY_DATE_LABEL,
              checkIn: nowStr,
              checkInMs: now.getTime(),
              checkOut: '-',
              hours: 'กำลังปฏิบัติงาน',
              mode: state.selectedWorkMode,
              status: isAfterNine ? 'ลงเวลาเข้างานแล้ว (หลัง 09:00)' : 'ตรงเวลา',
              statusType: isAfterNine ? 'info' : 'success'
            };
            HRData.attendanceLogs.unshift(newLog);
            me.workMode = state.selectedWorkMode;
            me.status = state.selectedWorkMode === 'Work From Home' ? 'Work From Home' : 'ปฏิบัติงานปกติ';
            me.statusType = state.selectedWorkMode === 'Work From Home' ? 'info' : 'success';
            persistState();
            runCloudSync(async (fb) => {
              await fb.saveAttendanceLog(newLog, false);
              await fb.saveEmployee(me, 'profile');
            });
            renderMainView();
            showToast(`กดลงเวลาเข้างานสำเร็จ เวลา ${nowStr} น. (${state.selectedWorkMode})`);
          } else if ((act === 'clock-out' || act === 'quick-clock') && existingTodayLog && existingTodayLog.checkOut === '-') {
            const now = new Date();
            const nowStr = now.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
            const diffSec = Math.max(1, Math.floor((now.getTime() - (existingTodayLog.checkInMs || now.getTime())) / 1000));
            const hrs = Math.floor(diffSec / 3600);
            const mins = Math.floor((diffSec % 3600) / 60);
            const secs = diffSec % 60;
            existingTodayLog.checkOut = nowStr;
            existingTodayLog.hours = hrs > 0
              ? `${hrs} ชม. ${mins} นาที`
              : (mins > 0 ? `${mins} นาที ${secs} วินาที` : `${secs} วินาที (ทดสอบจริง)`);
            existingTodayLog.status = 'ลงเวลาออกงานแล้ว';
            existingTodayLog.statusType = 'success';
            persistState();
            runCloudSync((fb) => fb.saveAttendanceLog(existingTodayLog, true));
            renderMainView();
            showToast(`กดลงเวลาออกงานสำเร็จ เวลา ${nowStr} น.`);
          }
        } else if (act === 'edit-self-contact') {
          openEditSelfProfileModal();
        }
      }
    });

    // Delegated Input / Change listeners for Filters & Live Search
    document.addEventListener('input', (e) => {
      if (e.target.id === 'emp-search-input') {
        state.empSearch = e.target.value;
        renderMainView();
        const input = document.getElementById('emp-search-input');
        if (input) {
          input.focus();
          input.setSelectionRange(state.empSearch.length, state.empSearch.length);
        }
      } else if (e.target.id === 'perf-search-input') {
        state.perfSearch = e.target.value;
        const q = state.perfSearch.trim().toLowerCase();
        if (q) {
          const role = getRoleConfig();
          const me = getCurrentUserEmployee();
          const match = HRData.employees.find((emp) => {
            if (role.id === 'employee' && emp.id !== me.id) return false;
            if (role.id === 'manager' && emp.department !== role.department) return false;
            return emp.name.toLowerCase().includes(q) || emp.id.toLowerCase().includes(q) || emp.position.toLowerCase().includes(q) || emp.department.toLowerCase().includes(q);
          });
          if (match) state.perfSelectedEmpId = match.id;
        }
        renderMainView();
        const input = document.getElementById('perf-search-input');
        if (input) {
          input.focus();
          input.setSelectionRange(state.perfSearch.length, state.perfSearch.length);
        }
      } else if (e.target.id === 'payroll-search-input') {
        state.payrollSearch = e.target.value;
        const q = state.payrollSearch.trim().toLowerCase();
        if (q) {
          const match = HRData.employees.find(
            (emp) => emp.name.toLowerCase().includes(q) || emp.id.toLowerCase().includes(q) || emp.position.toLowerCase().includes(q) || emp.department.toLowerCase().includes(q)
          );
          if (match) state.payrollSelectedEmpId = match.id;
        }
        renderMainView();
        const input = document.getElementById('payroll-search-input');
        if (input) {
          input.focus();
          input.setSelectionRange(state.payrollSearch.length, state.payrollSearch.length);
        }
      } else if (e.target.id === 'work-mode-select') {
        state.selectedWorkMode = e.target.value;
      }
    });

    document.addEventListener('change', (e) => {
      if (e.target.id === 'emp-dept-filter') {
        state.empDeptFilter = e.target.value;
        renderMainView();
      } else if (e.target.id === 'emp-status-filter') {
        state.empStatusFilter = e.target.value;
        renderMainView();
      } else if (e.target.id === 'work-mode-select') {
        state.selectedWorkMode = e.target.value.trim() || 'สำนักงานใหญ่';
      } else if (e.target.id === 'self-avatar-input' && e.target.files && e.target.files[0]) {
        resizeImageFileToDataUrl(e.target.files[0], (dataUrl) => {
          state.tempSelfAvatarUrl = dataUrl;
          const me = getCurrentUserEmployee();
          const preview = document.getElementById('self-avatar-preview-wrap');
          if (preview) {
            preview.innerHTML = renderAvatarHtml({ ...me, avatarUrl: dataUrl }, 'emp-avatar', 'width:68px; height:68px; font-size:21px;');
          }
        });
      } else if (e.target.id === 'quick-avatar-upload' && e.target.files && e.target.files[0]) {
        resizeImageFileToDataUrl(e.target.files[0], (dataUrl) => {
          const me = getCurrentUserEmployee();
          me.avatarUrl = dataUrl;
          persistState();
          renderShell();
          renderMainView();
          showToast('อัปเดตรูปโปรไฟล์ส่วนตัวเรียบร้อยแล้ว');
        });
      } else if (e.target.id === 'payroll-emp-select') {
        state.payrollSelectedEmpId = e.target.value;
        renderMainView();
      } else if (e.target.id === 'perf-emp-select') {
        state.perfSelectedEmpId = e.target.value;
        renderMainView();
      } else if (e.target.id === 'leave-type-input') {
        const isResig = e.target.value.includes('ขอลาออก');
        const endCol = document.getElementById('leave-end-col');
        const endInput = document.getElementById('leave-end-input');
        const startCol = document.getElementById('leave-start-col');
        const startLabel = document.getElementById('leave-start-label');
        const reasonLabel = document.getElementById('leave-reason-label');
        if (endCol && endInput && startCol && startLabel && reasonLabel) {
          endCol.classList.toggle('hidden', isResig);
          endInput.required = !isResig;
          startCol.className = isResig ? 'col-12' : 'col-6';
          startLabel.textContent = isResig ? 'วันที่มีผลลาออก (วันทำงานวันสุดท้าย) *' : 'ตั้งแต่วันที่ *';
          reasonLabel.textContent = isResig ? 'เหตุผลการขอลาออกและการส่งมอบงาน *' : 'เหตุผลการลาและการส่งมอบงานระหว่างลา *';
        }
      } else if (e.target.matches('[data-applicant-stage]')) {
        const appId = e.target.getAttribute('data-applicant-stage');
        const newStage = e.target.value;
        const app = (HRData.applicants || []).find((a) => a.id === appId);
        if (app) {
          const stageTypeMap = {
            'สมัครใหม่': 'info',
            'คัดกรองแล้ว': 'info',
            'นัดสัมภาษณ์': 'purple',
            'เสนอสัญญา': 'warning',
            'รับเข้าทำงาน': 'success',
            'ไม่ผ่าน': 'danger'
          };
          const stageKeyMap = {
            'สมัครใหม่': 'applied',
            'คัดกรองแล้ว': 'screening',
            'นัดสัมภาษณ์': 'interview',
            'เสนอสัญญา': 'offer',
            'รับเข้าทำงาน': 'hired'
          };
          const oldKey = stageKeyMap[app.stage || 'สมัครใหม่'];
          const newKey = stageKeyMap[newStage];
          const job = HRData.jobPositions.find((j) => j.id === app.jobId);
          if (job && job.stages && oldKey !== newKey) {
            if (oldKey && job.stages[oldKey] > 0) job.stages[oldKey] -= 1;
            if (newKey) job.stages[newKey] = (job.stages[newKey] || 0) + 1;
          }
          app.stage = newStage;
          app.stageType = stageTypeMap[newStage] || 'info';
          persistState();
          renderShell();
          renderMainView();
          showToast(`อัปเดตสถานะผู้สมัคร คุณ${app.fullName} เป็น "${newStage}" แล้ว`);
        }
      }
    });

    // Delegated Form Submissions
    document.addEventListener('submit', (e) => {
      e.preventDefault();
      const form = e.target;

      if (form.id === 'pin-verify-form') {
        const pin = document.getElementById('security-pin-input').value.trim();
        if (pin === '1234') {
          state.securityUnlocked = true;
          closeModal();
          renderShell();
          renderMainView();
          showToast('ยืนยันตัวตนสำเร็จ ปลดล็อกข้อมูลเงินเดือนและข้อมูลส่วนบุคคลแล้ว');
        } else {
          showToast('รหัส PIN ไม่ถูกต้อง (กรุณาใช้รหัสทดสอบ 1234)', 'warning');
        }
      } else if (form.id === 'leave-request-form') {
        const me = getCurrentUserEmployee();
        const leaveType = document.getElementById('leave-type-input').value;
        const isResignation = leaveType.includes('ขอลาออก');
        const start = document.getElementById('leave-start-input').value;
        const end = isResignation ? start : document.getElementById('leave-end-input').value;
        const reason = document.getElementById('leave-reason-input').value.trim();
        const d1 = new Date(start);
        const d2 = new Date(end);
        const diffDays = isResignation ? 0 : Math.max(1, Math.round((d2 - d1) / (1000 * 60 * 60 * 24)) + 1);
        const newId = 'LV-2026-' + String(Date.now()).slice(-4);

        const newLeave = {
          id: newId,
          empId: me.id,
          empName: me.name,
          department: me.department,
          leaveType,
          isResignation,
          startDate: start,
          endDate: end,
          dateDisplay: isResignation ? `มีผลวันที่ ${start}` : `${start} ถึง ${end}`,
          days: diffDays,
          reason,
          status: 'รออนุมัติ',
          statusType: 'warning',
          submittedAt: 'เมื่อสักครู่',
          approverNote: '',
          step: 2
        };
        HRData.leaveRequests.unshift(newLeave);

        const newNotif = {
          id: 'N-' + Date.now(),
          category: 'leave',
          title: isResignation ? `คำร้องขอลาออกใหม่ ${newId} รอการอนุมัติ` : `คำร้องขอลาใหม่ ${newId} รอการอนุมัติ`,
          desc: isResignation ? `คุณ${me.name} ยื่นขอลาออก มีผลวันที่ ${start}` : `คุณ${me.name} ยื่น ${leaveType} จำนวน ${diffDays} วัน`,
          time: 'เมื่อสักครู่',
          unread: true,
          targetView: 'leave'
        };
        HRData.notifications.unshift(newNotif);

        persistState();
        runCloudSync(async (fb) => {
          await fb.saveLeaveRequest(newLeave, false);
          await fb.saveNotification(newNotif, false);
        });
        closeModal();
        renderShell();
        renderMainView();
        showToast(
          isResignation
            ? `ส่งคำร้องขอลาออก (${newId}) เข้าสู่ระบบรอการอนุมัติเรียบร้อยแล้ว`
            : `ส่งคำร้องขอลา ${newId} (${diffDays} วัน) เข้าสู่ระบบอนุมัติเรียบร้อยแล้ว`
        );
      } else if (form.id === 'add-employee-form') {
        const name = document.getElementById('new-emp-name').value.trim();
        const rawNid = document.getElementById('new-emp-nid').value.trim();
        const phone = document.getElementById('new-emp-phone').value.trim();
        const position = document.getElementById('new-emp-pos').value.trim();
        const department = document.getElementById('new-emp-dept').value;
        const education = document.getElementById('new-emp-edu').value.trim() || 'ปริญญาตรี';
        const baseSalary = Number(document.getElementById('new-emp-salary').value) || 45000;
        const email = document.getElementById('new-emp-email').value.trim();
        const bank = document.getElementById('new-emp-bank').value.trim() || 'KBANK •••-2-77100-•';
        const status = document.getElementById('new-emp-status').value;
        const customWorkMode = document.getElementById('new-emp-workmode')?.value.trim();

        const nidDigits = rawNid.replace(/\D/g, '');
        if (nidDigits.length !== 13) {
          showToast('กรุณากรอกเลขประจำตัวประชาชนให้ครบ 13 หลัก', 'warning');
          return;
        }
        const nidPair = formatNationalIdPair(rawNid);

        const maxNum = HRData.employees.reduce((mx, e) => Math.max(mx, Number(e.id.replace(/\D/g, '')) || 0), 10);
        const newId = 'EMP-' + String(maxNum + 1).padStart(3, '0');
        const parts = name.split(/\s+/);
        const initials = (parts[0]?.[0] || 'พ') + (parts[1]?.[0] || 'ม');
        const statusMap = { 'ปฏิบัติงานปกติ': 'success', 'Work From Home': 'info', 'ทดลองงาน': 'purple' };

        const newEmp = {
          id: newId,
          name,
          position,
          department,
          status,
          statusType: statusMap[status] || 'info',
          workMode: customWorkMode || (status === 'Work From Home' ? 'Work From Home (Hybrid)' : 'สำนักงานใหญ่'),
          email,
          phone,
          joinDate: '28 ธ.ค. 2569',
          employmentType: status === 'ทดลองงาน' ? 'ทดลองงาน (120 วัน)' : 'พนักงานประจำ',
          manager: 'พิมพ์ชนก สุขสวัสดิ์',
          initials,
          avatarColor: '#354F52',
          education,
          resignationApproved: false,
          nationalId: nidPair.full,
          nationalIdMasked: nidPair.masked,
          bankAccountMasked: bank,
          baseSalary,
          allowance: 2500,
          otPay: 0,
          socialSecurity: 750,
          pvdDeduction: Math.round(baseSalary * 0.05),
          taxDeduction: Math.round(baseSalary * 0.04),
          leaveQuota: { annual: { used: 0, total: 10 }, sick: { used: 0, total: 30 }, personal: { used: 0, total: 6 } },
          kpiScore: 85,
          grade: 'B+',
          competencies: { quality: 85, teamwork: 86, leadership: 80, innovation: 85, punctuality: 89 }
        };
        HRData.employees.unshift(newEmp);
        HRData.orgStats.totalEmployees += 1;

        persistState();
        runCloudSync(async (fb) => {
          await fb.saveEmployee(newEmp, 'full');
          await fb.saveWorkspaceStats(HRData.orgStats);
        });
        closeModal();
        renderShell();
        renderMainView();
        showToast(`เพิ่มประวัติพนักงานใหม่ คุณ${name} (${newId}) เรียบร้อยแล้ว`);
      } else if (form.id === 'edit-employee-form') {
        const emp = HRData.employees.find((x) => x.id === form.dataset.empId);
        if (!emp) return;

        const rawNid = document.getElementById('edit-emp-nid').value.trim();
        const nidDigits = rawNid.replace(/\D/g, '');
        if (nidDigits.length > 0 && nidDigits.length !== 13 && !rawNid.includes('•')) {
          showToast('กรุณากรอกเลขประจำตัวประชาชนให้ครบ 13 หลัก', 'warning');
          return;
        }

        const newName = document.getElementById('edit-emp-name').value.trim();
        const newStatus = document.getElementById('edit-emp-status').value;
        const statusMap = {
          'ปฏิบัติงานปกติ': 'success',
          'Work From Home': 'info',
          'ลางานวันนี้': 'warning',
          'ทดลองงาน': 'purple',
          'ลาออก (อนุมัติแล้ว)': 'danger'
        };

        emp.name = newName;
        const parts = newName.split(/\s+/);
        emp.initials = (parts[0]?.[0] || emp.initials[0] || 'พ') + (parts[1]?.[0] || emp.initials[1] || '');
        if (!rawNid.includes('•')) {
          const nidPair = formatNationalIdPair(rawNid);
          emp.nationalId = nidPair.full;
          emp.nationalIdMasked = nidPair.masked;
        }
        emp.phone = document.getElementById('edit-emp-phone').value.trim();
        emp.email = document.getElementById('edit-emp-email').value.trim();
        emp.position = document.getElementById('edit-emp-pos').value.trim();
        emp.department = document.getElementById('edit-emp-dept').value;
        emp.education = document.getElementById('edit-emp-edu').value.trim();
        emp.status = newStatus;
        emp.statusType = statusMap[newStatus] || 'info';
        emp.resignationApproved = newStatus === 'ลาออก (อนุมัติแล้ว)';
        const editedWorkMode = document.getElementById('edit-emp-workmode')?.value.trim();
        if (newStatus === 'ลาออก (อนุมัติแล้ว)') {
          emp.workMode = editedWorkMode || 'พ้นสภาพพนักงาน (อนุมัติลาออกแล้ว)';
        } else {
          emp.workMode = editedWorkMode || emp.workMode;
        }
        emp.baseSalary = Number(document.getElementById('edit-emp-salary').value) || emp.baseSalary;
        emp.allowance = Number(document.getElementById('edit-emp-allowance').value) || 0;
        emp.bankAccountMasked = document.getElementById('edit-emp-bank').value.trim() || emp.bankAccountMasked;

        persistState();
        runCloudSync((fb) => fb.saveEmployee(emp, 'full'));
        closeModal();
        renderShell();
        renderMainView();
        showToast(`บันทึกการแก้ไขข้อมูลของ คุณ${emp.name} (${emp.id}) เรียบร้อยแล้ว`);
      } else if (form.id === 'confirm-delete-emp-form') {
        const empId = form.dataset.empId;
        const idx = HRData.employees.findIndex((x) => x.id === empId);
        if (idx !== -1 && isApprovedResignation(HRData.employees[idx])) {
          const removed = HRData.employees.splice(idx, 1)[0];
          HRData.orgStats.totalEmployees = Math.max(1, HRData.orgStats.totalEmployees - 1);
          if (state.selectedEmpId === empId) {
            state.selectedEmpId = HRData.employees[0]?.id || 'EMP-001';
          }
          if (state.currentView === 'profile') {
            state.currentView = 'employees';
          }
          persistState();
          runCloudSync((fb) => fb.deleteEmployee(empId, HRData.orgStats));
          closeModal();
          renderShell();
          renderMainView();
          showToast(`ลบรายชื่อ คุณ${removed.name} (${removed.id}) ออกจากทะเบียนพนักงานเรียบร้อยแล้ว`);
        }
      } else if (form.id === 'evaluate-emp-form') {
        const emp = HRData.employees.find((x) => x.id === form.dataset.empId);
        if (emp) {
          ['quality', 'teamwork', 'leadership', 'innovation', 'punctuality'].forEach((k) => {
            emp.competencies[k] = Math.min(100, Math.max(50, Number(document.getElementById('eval-' + k).value) || 85));
          });
          const avg = Math.round((emp.competencies.quality + emp.competencies.teamwork + emp.competencies.leadership + emp.competencies.innovation + emp.competencies.punctuality) / 5);
          emp.kpiScore = avg;
          emp.grade = avg >= 94 ? 'A+' : (avg >= 89 ? 'A' : (avg >= 84 ? 'B+' : 'B'));
        }
        persistState();
        if (emp) {
          runCloudSync((fb) => fb.saveEmployee(emp, 'kpi'));
        }
        closeModal();
        renderMainView();
        showToast(`บันทึกคะแนนประเมินผลของ คุณ${emp.name} (เกรด ${emp.grade}) แล้ว`);
      } else if (form.id === 'create-job-form') {
        const title = document.getElementById('job-title-input').value.trim();
        const department = document.getElementById('job-dept-input').value;
        const headcount = Number(document.getElementById('job-count-input').value) || 1;
        const salaryRange = document.getElementById('job-salary-input').value.trim();

        const newJob = {
          id: 'JOB-' + String(Date.now()).slice(-4),
          title,
          department,
          headcount,
          applicants: 1,
          salaryRange,
          urgency: 'เปิดรับใหม่',
          urgencyType: 'info',
          stages: { applied: 1, screening: 0, interview: 0, offer: 0, hired: 0 }
        };
        HRData.jobPositions.unshift(newJob);
        persistState();
        runCloudSync((fb) => fb.saveJobPosition(newJob));
        closeModal();
        renderMainView();
        showToast(`เปิดรับสมัครตำแหน่ง "${title}" (${headcount} อัตรา) เรียบร้อยแล้ว`);
      } else if (form.id === 'create-ann-form') {
        const title = document.getElementById('ann-title-input').value.trim();
        const category = document.getElementById('ann-cat-input').value;
        const pinned = document.getElementById('ann-pinned-input')?.checked ?? true;
        const summary = document.getElementById('ann-body-input').value.trim();
        const role = getRoleConfig();
        const catBadgeMap = { 'นโยบายองค์กร': 'danger', 'การประเมินผล': 'warning', 'สวัสดิการพนักงาน': 'success', 'รับสมัครงานภายใน': 'info', 'กิจกรรมภายใน': 'info' };

        const newAnn = {
          id: 'ANN-' + Date.now().toString().slice(-4),
          title,
          category,
          badgeType: catBadgeMap[category] || 'info',
          pinned,
          date: '28 ธ.ค. 2569',
          author: role.name,
          summary
        };
        HRData.announcements.unshift(newAnn);
        const newNotif = {
          id: 'N-' + Date.now(),
          category: 'announcement',
          title: `ประกาศใหม่: ${title}`,
          desc: summary.slice(0, 70) + '...',
          time: 'เมื่อสักครู่',
          unread: true,
          targetView: 'announcements'
        };
        HRData.notifications.unshift(newNotif);
        persistState();
        runCloudSync(async (fb) => {
          await fb.saveAnnouncement(newAnn);
          await fb.saveNotification(newNotif, false);
        });
        closeModal();
        renderShell();
        renderMainView();
        showToast('เผยแพร่ประกาศองค์กรและส่งการแจ้งเตือนถึงพนักงานทุกคนแล้ว');
      } else if (form.id === 'edit-ann-form') {
        const ann = HRData.announcements.find((a) => a.id === form.dataset.annId);
        if (ann) {
          const category = document.getElementById('edit-ann-cat').value;
          const catBadgeMap = { 'นโยบายองค์กร': 'danger', 'การประเมินผล': 'warning', 'สวัสดิการพนักงาน': 'success', 'รับสมัครงานภายใน': 'info', 'กิจกรรมภายใน': 'info' };
          ann.title = document.getElementById('edit-ann-title').value.trim();
          ann.category = category;
          ann.badgeType = catBadgeMap[category] || 'info';
          ann.pinned = document.getElementById('edit-ann-pinned').checked;
          ann.summary = document.getElementById('edit-ann-body').value.trim();
        }
        persistState();
        if (ann) {
          runCloudSync((fb) => fb.saveAnnouncement(ann));
        }
        closeModal();
        renderMainView();
        showToast('บันทึกการแก้ไขประกาศข่าวสารเรียบร้อยแล้ว');
      } else if (form.id === 'delete-ann-form') {
        const idx = HRData.announcements.findIndex((a) => a.id === form.dataset.annId);
        if (idx !== -1) {
          const removed = HRData.announcements.splice(idx, 1)[0];
          persistState();
          runCloudSync((fb) => fb.deleteAnnouncement(removed.id));
          closeModal();
          renderMainView();
          showToast(`ลบประกาศ "${removed.title}" เรียบร้อยแล้ว`, 'warning');
        }
      } else if (form.id === 'edit-payroll-form') {
        const emp = HRData.employees.find((e) => e.id === form.dataset.empId);
        if (emp) {
          emp.baseSalary = Math.max(0, Number(document.getElementById('pay-base-input').value) || 0);
          emp.allowance = Math.max(0, Number(document.getElementById('pay-allow-input').value) || 0);
          emp.otPay = Math.max(0, Number(document.getElementById('pay-ot-input').value) || 0);
          emp.socialSecurity = Math.max(0, Number(document.getElementById('pay-sso-input').value) || 0);
          emp.pvdDeduction = Math.max(0, Number(document.getElementById('pay-pvd-input').value) || 0);
          emp.taxDeduction = Math.max(0, Number(document.getElementById('pay-tax-input').value) || 0);
          emp.bankAccountMasked = document.getElementById('pay-bank-input').value.trim() || emp.bankAccountMasked;
          state.securityUnlocked = true; // Auto-show updated numbers to HR immediately after editing!
        }
        persistState();
        if (emp) {
          runCloudSync((fb) => fb.saveEmployee(emp, 'payroll'));
        }
        closeModal();
        renderShell();
        renderMainView();
        showToast(`บันทึกข้อมูลเงินเดือนและรายการหักของ คุณ${emp.name} เรียบร้อยแล้ว`);
      } else if (form.id === 'benefit-form') {
        const rawIdx = form.dataset.benefitIdx;
        const existingBenefit = rawIdx !== '' ? HRData.benefitsCatalog[Number(rawIdx)] : null;
        const payload = {
          id: existingBenefit && existingBenefit.id ? existingBenefit.id : 'BEN-' + Date.now(),
          category: document.getElementById('ben-cat-input').value.trim(),
          badge: document.getElementById('ben-badge-input').value.trim(),
          title: document.getElementById('ben-title-input').value.trim(),
          coverage: document.getElementById('ben-cov-input').value.trim(),
          remaining: document.getElementById('ben-rem-input').value.trim()
        };
        if (rawIdx !== '') {
          HRData.benefitsCatalog[Number(rawIdx)] = payload;
        } else {
          HRData.benefitsCatalog.unshift(payload);
        }
        persistState();
        runCloudSync((fb) => fb.saveBenefit(payload));
        closeModal();
        renderMainView();
        showToast(rawIdx !== '' ? 'บันทึกการแก้ไขสวัสดิการพนักงานแล้ว' : 'เพิ่มรายการสวัสดิการใหม่เรียบร้อยแล้ว');
      } else if (form.id === 'edit-contact-form') {
        const me = getCurrentUserEmployee();
        const rawNid = document.getElementById('self-nid-input').value.trim();
        const nidDigits = rawNid.replace(/\D/g, '');
        if (nidDigits.length > 0 && nidDigits.length !== 13 && !rawNid.includes('•')) {
          showToast('กรุณากรอกเลขประจำตัวประชาชนให้ครบ 13 หลัก', 'warning');
          return;
        }
        const newName = document.getElementById('self-name-input').value.trim();
        me.name = newName;
        const parts = newName.split(/\s+/);
        me.initials = (parts[0]?.[0] || me.initials[0] || 'พ') + (parts[1]?.[0] || me.initials[1] || '');
        if (!rawNid.includes('•')) {
          const nidPair = formatNationalIdPair(rawNid);
          me.nationalId = nidPair.full;
          me.nationalIdMasked = nidPair.masked;
        }
        me.phone = document.getElementById('self-phone-input').value.trim();
        // Corporate email is strictly read-only for self-profile edit (me.email unchanged)
        me.education = document.getElementById('self-edu-input').value.trim();
        me.workMode = document.getElementById('self-mode-input').value.trim() || me.workMode;
        me.bankAccountMasked = document.getElementById('self-bank-input').value.trim() || me.bankAccountMasked;
        if (state.tempSelfAvatarUrl !== undefined) {
          me.avatarUrl = state.tempSelfAvatarUrl;
        }

        const role = getRoleConfig();
        if (role.userEmpId === me.id) {
          role.name = 'คุณ' + me.name;
          role.initials = me.initials;
        }

        persistState();
        runCloudSync((fb) => fb.saveEmployee(me, 'full'));
        closeModal();
        renderShell();
        renderMainView();
        showToast('บันทึกการแก้ไขข้อมูลโปรไฟล์ส่วนตัวเรียบร้อยแล้ว');
      } else if (form.id === 'demo-login-form') {
        const rawUser = document.getElementById('login-username').value.trim().toLowerCase();
        const rawPass = document.getElementById('login-password').value.trim();
        const remember = document.getElementById('login-remember').checked;
        const errBox = document.getElementById('login-error-alert');

        if (rawPass !== 'demo1234' && rawPass !== '1234') {
          errBox.textContent = 'รหัสผ่านไม่ถูกต้อง กรุณาใช้รหัสผ่านสาธิต: demo1234';
          errBox.classList.remove('hidden');
          return;
        }

        // Match against 4 preset roles first
        const presetMatch = Object.values(DEMO_ACCOUNTS).find(
          (acc) => acc.email.toLowerCase() === rawUser || acc.empId.toLowerCase() === rawUser
        );
        if (presetMatch) {
          performLogin(presetMatch.role, remember);
          return;
        }

        // Match against any of the employees in HRData.employees
        const empMatch = HRData.employees.find(
          (emp) => emp.email.toLowerCase() === rawUser || emp.id.toLowerCase() === rawUser
        );
        if (empMatch) {
          const inferredRole = empMatch.department === 'ทรัพยากรมนุษย์ (HR)' ? 'hr' : 'employee';
          performLogin(inferredRole, remember, empMatch);
          return;
        }

        errBox.textContent = 'ไม่พบบัญชีผู้ใช้งาน กรุณาระบุอีเมล เช่น pimchanok.s@smarthr.co.th หรือรหัส EMP-001 ถึง EMP-010';
        errBox.classList.remove('hidden');
      } else if (form.id === 'public-job-apply-form') {
        const jobId = document.getElementById('apply-job-select').value;
        const fullName = document.getElementById('apply-fullname-input').value.trim();
        const phone = document.getElementById('apply-phone-input').value.trim();
        const email = document.getElementById('apply-email-input').value.trim();
        const experienceYears = Math.max(0, Number(document.getElementById('apply-exp-input').value) || 0);
        const education = document.getElementById('apply-edu-select').value;
        const intro = document.getElementById('apply-intro-input').value.trim();

        const job = HRData.jobPositions.find((j) => j.id === jobId) || HRData.jobPositions[0];
        if (!HRData.applicants) HRData.applicants = [];
        const newApp = {
          id: 'APP-2026-' + String(Date.now()).slice(-4) + String(Math.floor(Math.random() * 10)),
          jobId: job ? job.id : jobId,
          jobTitle: job ? job.title : 'ตำแหน่งทั่วไป',
          department: job ? job.department : '-',
          fullName,
          phone,
          email,
          experienceYears,
          education,
          intro,
          appliedAt: TODAY_DATE_LABEL,
          stage: 'สมัครใหม่',
          stageType: 'info'
        };
        HRData.applicants.unshift(newApp);

        if (job) {
          job.applicants += 1;
          job.stages.applied += 1;
        }

        const newNotif = {
          id: 'N-' + Date.now(),
          category: 'announcement',
          title: `ผู้สมัครงานใหม่: ${fullName}`,
          desc: `สมัครตำแหน่ง ${job ? job.title : ''} (${education}, ประสบการณ์ ${experienceYears} ปี)`,
          time: 'เมื่อสักครู่',
          unread: true,
          targetView: 'recruitment'
        };
        HRData.notifications.unshift(newNotif);

        hasUnsyncedLocalChanges = true;
        saveLocalState();

        if (isHttpMode) {
          fetch('/api/applicants', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
            body: JSON.stringify({
              applicant: newApp,
              notification: newNotif,
              snapshot: extractSharedSnapshot()
            })
          })
            .then((r) => (r.ok ? r.json() : null))
            .then((res) => {
              if (res && res.ok && typeof res.version === 'number') {
                localSyncVersion = Math.max(localSyncVersion, res.version);
                hasUnsyncedLocalChanges = false;
                if (res.data) {
                  applySharedSnapshot(res.data, false);
                }
                saveLocalState();
                if (state.isAuthenticated) {
                  renderShell();
                  renderMainView();
                }
              } else {
                pushSharedState(false);
              }
            })
            .catch(() => {
              pushSharedState(false);
            });
        }

        closeModal();
        if (state.isAuthenticated) {
          renderShell();
          renderMainView();
        }
        showToast(`บันทึกใบสมัครงานตำแหน่ง "${job ? job.title : ''}" ส่งถึงฝ่าย HR เรียบร้อยแล้ว`);
      }
    });

    // Show/Hide Password Toggle & 1-Click Demo Role Login Cards
    const togglePwdBtn = document.getElementById('toggle-pwd-btn');
    if (togglePwdBtn) {
      togglePwdBtn.addEventListener('click', () => {
        const pwdInput = document.getElementById('login-password');
        const isPwd = pwdInput.type === 'password';
        pwdInput.type = isPwd ? 'text' : 'password';
        togglePwdBtn.textContent = isPwd ? 'ซ่อน' : 'แสดง';
      });
    }

    document.querySelectorAll('[data-demo-login]').forEach((card) => {
      card.addEventListener('click', () => {
        const roleKey = card.dataset.demoLogin;
        const acc = DEMO_ACCOUNTS[roleKey];
        if (acc) {
          document.getElementById('login-username').value = acc.email;
          document.getElementById('login-password').value = 'demo1234';
          const remember = document.getElementById('login-remember').checked;
          performLogin(roleKey, remember);
        }
      });
    });
  }

  // Initialize Application (Load persisted local/IndexedDB data first, then sync with server)
  document.addEventListener('DOMContentLoaded', () => {
    ensureBenefitIds();
    loadLocalState();
    bindEvents();
    initLanSync();
    let savedRole = null;
    try {
      savedRole = sessionStorage.getItem('smarthr_demo_role');
    } catch (_) {}

    if (savedRole && HRData.roles[savedRole]) {
      performLogin(savedRole, true);
    } else {
      syncAuthVisibility();
    }
  });
})();
