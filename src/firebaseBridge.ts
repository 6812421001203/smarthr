import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, googleProvider } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';

type StatusType = 'success' | 'info' | 'warning' | 'purple' | 'danger';
type SimpleStatusType = 'success' | 'info' | 'warning' | 'danger';
type LeaveStatusType = 'warning' | 'success' | 'danger';
type GradeType = 'A+' | 'A' | 'B+' | 'B' | 'C+' | 'C';
type LeaveStatus = 'รออนุมัติ' | 'อนุมัติแล้ว' | 'ไม่อนุมัติ';
type NotifCategory = 'leave' | 'performance' | 'announcement';
type TargetView =
  | 'dashboard'
  | 'employees'
  | 'profile'
  | 'attendance'
  | 'leave'
  | 'payroll'
  | 'performance'
  | 'recruitment'
  | 'announcements'
  | 'reports';

const ID_REGEX = /^[a-zA-Z0-9_-]+$/;

function sanitizeId(raw: unknown, fallbackPrefix: string): string {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 128);
  if (cleaned && ID_REGEX.test(cleaned)) {
    return cleaned;
  }
  return `${fallbackPrefix}-${Date.now()}`;
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  const str = String(val ?? fallback).trim();
  if (str.length === 0) return fallback.slice(0, maxLen);
  return str.slice(0, maxLen);
}

function clampOptionalString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function pickEnum<T extends string>(val: unknown, allowed: readonly T[], fallback: T): T {
  const s = String(val ?? '');
  return (allowed as readonly string[]).includes(s) ? (s as T) : fallback;
}

const VALID_EMP_STATUS_TYPES = ['success', 'info', 'warning', 'purple', 'danger'] as const;
const VALID_SIMPLE_STATUS_TYPES = ['success', 'info', 'warning', 'danger'] as const;
const VALID_LEAVE_STATUSES = ['รออนุมัติ', 'อนุมัติแล้ว', 'ไม่อนุมัติ'] as const;
const VALID_LEAVE_STATUS_TYPES = ['warning', 'success', 'danger'] as const;
const VALID_GRADES = ['A+', 'A', 'B+', 'B', 'C+', 'C'] as const;
const VALID_NOTIF_CATEGORIES = ['leave', 'performance', 'announcement'] as const;
const VALID_TARGET_VIEWS = [
  'dashboard',
  'employees',
  'profile',
  'attendance',
  'leave',
  'payroll',
  'performance',
  'recruitment',
  'announcements',
  'reports',
] as const;

interface CloudOverlay {
  workspace: Record<string, unknown> | null;
  employees: Record<string, unknown>[];
  attendanceLogs: Record<string, unknown>[];
  leaveRequests: Record<string, unknown>[];
  benefitsCatalog: Record<string, unknown>[];
  jobPositions: Record<string, unknown>[];
  applicants: Record<string, unknown>[];
  announcements: Record<string, unknown>[];
  notifications: Record<string, unknown>[];
  deletedIds: string[];
}

interface BridgeCallbacks {
  onAuthChange?: (user: { uid: string; displayName: string; email: string; photoURL: string } | null, authReady: boolean) => void;
  onCloudDataLoaded?: (overlay: CloudOverlay) => void;
  onSyncError?: (message: string) => void;
}

class SmartHRFirebaseBridge {
  private authReady = false;
  private currentUser: User | null = null;
  private callbacks: BridgeCallbacks = {};
  private knownIds: Record<string, Set<string>> = {
    employees: new Set(),
    employeePrivate: new Set(),
    attendanceLogs: new Set(),
    leaveRequests: new Set(),
    benefits: new Set(),
    jobPositions: new Set(),
    applicants: new Set(),
    announcements: new Set(),
    notifications: new Set(),
  };
  private deletedIds: string[] = [];
  private workspaceInitialized = false;
  private unsubscribeAuth: (() => void) | null = null;

  public init(callbacks: BridgeCallbacks = {}): void {
    this.callbacks = callbacks;
    if (this.unsubscribeAuth) {
      this.unsubscribeAuth();
    }

    this.unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      this.authReady = true;
      this.currentUser = user;

      if (!user || !user.emailVerified) {
        this.resetMemoryState();
        this.callbacks.onAuthChange?.(null, true);
        return;
      }

      const publicUser = {
        uid: user.uid,
        displayName: user.displayName || user.email || 'SmartHR User',
        email: user.email || '',
        photoURL: user.photoURL || '',
      };
      this.callbacks.onAuthChange?.(publicUser, true);

      try {
        await this.ensureUserAndWorkspace(user);
        const overlay = await this.loadWorkspaceOverlay(user.uid);
        this.callbacks.onCloudDataLoaded?.(overlay);
      } catch (err) {
        console.error('Failed to initialize SmartHR Firebase workspace:', err);
        this.callbacks.onSyncError?.(
          err instanceof Error ? err.message : 'ไม่สามารถซิงก์ข้อมูลจาก Firebase ได้',
        );
      }
    });
  }

  private resetMemoryState(): void {
    Object.values(this.knownIds).forEach((s) => s.clear());
    this.deletedIds = [];
    this.workspaceInitialized = false;
  }

  public isSignedIn(): boolean {
    return Boolean(this.authReady && this.currentUser && this.currentUser.emailVerified);
  }

  public getCurrentUser(): { uid: string; displayName: string; email: string; photoURL: string } | null {
    if (!this.isSignedIn() || !this.currentUser) return null;
    return {
      uid: this.currentUser.uid,
      displayName: this.currentUser.displayName || this.currentUser.email || 'SmartHR User',
      email: this.currentUser.email || '',
      photoURL: this.currentUser.photoURL || '',
    };
  }

  public async signInWithGoogle(): Promise<{ uid: string; displayName: string; email: string; photoURL: string }> {
    const result = await signInWithPopup(auth, googleProvider);
    const user = result.user;
    return {
      uid: user.uid,
      displayName: user.displayName || user.email || 'SmartHR User',
      email: user.email || '',
      photoURL: user.photoURL || '',
    };
  }

  public async signOutGoogle(): Promise<void> {
    this.resetMemoryState();
    await signOut(auth);
  }

  private requireUid(): string {
    if (!this.authReady || !this.currentUser || !this.currentUser.emailVerified) {
      throw new Error('User must be signed in with a verified Google account.');
    }
    return this.currentUser.uid;
  }

  private async ensureUserAndWorkspace(user: User): Promise<void> {
    const uid = user.uid;
    const userPath = `users/${uid}`;
    const privatePath = `users/${uid}/private/info`;
    const wsPath = `workspaces/${uid}`;

    try {
      const userRef = doc(db, 'users', uid);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) {
        await setDoc(userRef, {
          uid,
          displayName: clampString(user.displayName || user.email, 120, 'SmartHR User'),
          role: 'employee',
          activeDemoRole: 'hr',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }

    try {
      const privateRef = doc(db, 'users', uid, 'private', 'info');
      const privateSnap = await getDoc(privateRef);
      if (!privateSnap.exists()) {
        await setDoc(privateRef, {
          ownerId: uid,
          email: clampString(user.email, 200, 'user@smarthr.co.th'),
          photoURL: clampOptionalString(user.photoURL, 500),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, privatePath);
    }

    try {
      const wsRef = doc(db, 'workspaces', uid);
      const wsSnap = await getDoc(wsRef);
      if (!wsSnap.exists()) {
        const defaultStats = (window as unknown as { HRData?: { orgStats?: Record<string, number> } }).HRData?.orgStats;
        await setDoc(wsRef, {
          ownerId: uid,
          companyName: 'บริษัท สมาร์ทเทค เอ็นเตอร์ไพรส์ จำกัด (มหาชน)',
          totalEmployees: clampNum(defaultStats?.totalEmployees, 0, 1000000, 248),
          presentToday: clampNum(defaultStats?.presentToday, 0, 1000000, 229),
          onLeaveToday: clampNum(defaultStats?.onLeaveToday, 0, 1000000, 14),
          absentOrLate: clampNum(defaultStats?.absentOrLate, 0, 1000000, 5),
          wfhToday: clampNum(defaultStats?.wfhToday, 0, 1000000, 42),
          openPositions: clampNum(defaultStats?.openPositions, 0, 100000, 12),
          monthlyPayrollTotal: clampNum(defaultStats?.monthlyPayrollTotal, 0, 10000000000, 14850000),
          retentionRate: clampNum(defaultStats?.retentionRate, 0, 100, 96.4),
          deletedIds: [],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      this.workspaceInitialized = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, wsPath);
    }
  }

  private async fetchSubcollection(uid: string, colName: string): Promise<Record<string, unknown>[]> {
    const colPath = `workspaces/${uid}/${colName}`;
    try {
      const q = query(
        collection(db, 'workspaces', uid, colName),
        where('ownerId', '==', uid),
        limit(100),
      );
      const snap = await getDocs(q);
      const idSet = this.knownIds[colName];
      idSet.clear();
      const rows: Record<string, unknown>[] = [];
      snap.forEach((docSnap) => {
        idSet.add(docSnap.id);
        rows.push({ id: docSnap.id, ...docSnap.data() });
      });
      return rows;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, colPath);
    }
  }

  public async reloadFromCloud(): Promise<CloudOverlay | null> {
    if (!this.isSignedIn() || !this.currentUser) return null;
    if (!this.workspaceInitialized) {
      await this.ensureUserAndWorkspace(this.currentUser);
    }
    return this.loadWorkspaceOverlay(this.currentUser.uid);
  }

  private async loadWorkspaceOverlay(uid: string): Promise<CloudOverlay> {
    const wsPath = `workspaces/${uid}`;
    let workspaceData: Record<string, unknown> | null = null;
    try {
      const wsSnap = await getDoc(doc(db, 'workspaces', uid));
      if (wsSnap.exists()) {
        workspaceData = wsSnap.data() as Record<string, unknown>;
        this.deletedIds = Array.isArray(workspaceData.deletedIds)
          ? (workspaceData.deletedIds as string[]).slice(0, 100)
          : [];
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, wsPath);
    }

    const [
      empDirRows,
      empPrivRows,
      attendanceLogs,
      leaveRequests,
      benefitsCatalog,
      jobPositions,
      applicants,
      announcements,
      notifications,
    ] = await Promise.all([
      this.fetchSubcollection(uid, 'employees'),
      this.fetchSubcollection(uid, 'employeePrivate'),
      this.fetchSubcollection(uid, 'attendanceLogs'),
      this.fetchSubcollection(uid, 'leaveRequests'),
      this.fetchSubcollection(uid, 'benefits'),
      this.fetchSubcollection(uid, 'jobPositions'),
      this.fetchSubcollection(uid, 'applicants'),
      this.fetchSubcollection(uid, 'announcements'),
      this.fetchSubcollection(uid, 'notifications'),
    ]);

    const privMap = new Map<string, Record<string, unknown>>();
    empPrivRows.forEach((p) => {
      privMap.set(String(p.id), p);
    });

    const employees = empDirRows.map((dir) => {
      const priv = privMap.get(String(dir.id)) || {};
      return {
        ...dir,
        email: priv.email ?? '',
        phone: priv.phone ?? '',
        nationalId: priv.nationalId ?? '',
        nationalIdMasked: priv.nationalIdMasked ?? '',
        bankAccountMasked: priv.bankAccountMasked ?? '',
        baseSalary: priv.baseSalary ?? 0,
        allowance: priv.allowance ?? 0,
        otPay: priv.otPay ?? 0,
        socialSecurity: priv.socialSecurity ?? 750,
        pvdDeduction: priv.pvdDeduction ?? 0,
        taxDeduction: priv.taxDeduction ?? 0,
      };
    });

    return {
      workspace: workspaceData,
      employees,
      attendanceLogs,
      leaveRequests,
      benefitsCatalog,
      jobPositions,
      applicants,
      announcements,
      notifications,
      deletedIds: [...this.deletedIds],
    };
  }

  private buildEmployeeDirectoryFields(emp: Record<string, unknown>, uid: string, id: string) {
    const lq = (emp.leaveQuota as Record<string, Record<string, unknown>>) || {};
    const comp = (emp.competencies as Record<string, unknown>) || {};
    return {
      id,
      workspaceId: uid,
      ownerId: uid,
      name: clampString(emp.name, 120, 'พนักงานใหม่'),
      position: clampString(emp.position, 120, 'พนักงาน'),
      department: clampString(emp.department, 120, 'เทคโนโลยีและผลิตภัณฑ์'),
      status: clampString(emp.status, 60, 'ปฏิบัติงานปกติ'),
      statusType: pickEnum<StatusType>(emp.statusType, VALID_EMP_STATUS_TYPES, 'info'),
      workMode: clampString(emp.workMode, 120, 'สำนักงานใหญ่'),
      joinDate: clampString(emp.joinDate, 60, '28 ธ.ค. 2569'),
      employmentType: clampString(emp.employmentType, 80, 'พนักงานประจำ'),
      manager: clampString(emp.manager, 120, 'พิมพ์ชนก สุขสวัสดิ์'),
      initials: clampString(emp.initials, 8, 'พน'),
      avatarColor: clampString(emp.avatarColor, 24, '#1B4D3E'),
      education: clampOptionalString(emp.education, 200),
      resignationApproved: Boolean(emp.resignationApproved),
      leaveQuota: {
        annual: {
          used: clampNum(lq.annual?.used, 0, 365, 0),
          total: clampNum(lq.annual?.total, 0, 365, 10),
        },
        sick: {
          used: clampNum(lq.sick?.used, 0, 365, 0),
          total: clampNum(lq.sick?.total, 0, 365, 30),
        },
        personal: {
          used: clampNum(lq.personal?.used, 0, 365, 0),
          total: clampNum(lq.personal?.total, 0, 365, 6),
        },
      },
      kpiScore: clampNum(emp.kpiScore, 0, 100, 85),
      grade: pickEnum<GradeType>(emp.grade, VALID_GRADES, 'B+'),
      competencies: {
        quality: clampNum(comp.quality, 0, 100, 85),
        teamwork: clampNum(comp.teamwork, 0, 100, 85),
        leadership: clampNum(comp.leadership, 0, 100, 80),
        innovation: clampNum(comp.innovation, 0, 100, 85),
        punctuality: clampNum(comp.punctuality, 0, 100, 85),
      },
    };
  }

  private buildEmployeePrivateFields(emp: Record<string, unknown>, uid: string, id: string) {
    return {
      id,
      workspaceId: uid,
      ownerId: uid,
      email: clampOptionalString(emp.email, 200),
      phone: clampOptionalString(emp.phone, 40),
      nationalId: clampOptionalString(emp.nationalId, 30),
      nationalIdMasked: clampOptionalString(emp.nationalIdMasked, 30),
      bankAccountMasked: clampOptionalString(emp.bankAccountMasked, 80),
      baseSalary: clampNum(emp.baseSalary, 0, 100000000, 0),
      allowance: clampNum(emp.allowance, 0, 100000000, 0),
      otPay: clampNum(emp.otPay, 0, 100000000, 0),
      socialSecurity: clampNum(emp.socialSecurity, 0, 1000000, 750),
      pvdDeduction: clampNum(emp.pvdDeduction, 0, 100000000, 0),
      taxDeduction: clampNum(emp.taxDeduction, 0, 100000000, 0),
    };
  }

  public async saveEmployee(
    emp: Record<string, unknown>,
    mode: 'full' | 'kpi' | 'payroll' | 'profile' = 'full',
  ): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(emp.id, 'EMP');
    const dirPath = `workspaces/${uid}/employees/${id}`;
    const privPath = `workspaces/${uid}/employeePrivate/${id}`;
    const dirRef = doc(db, 'workspaces', uid, 'employees', id);
    const privRef = doc(db, 'workspaces', uid, 'employeePrivate', id);

    const dirExists = this.knownIds.employees.has(id);
    const privExists = this.knownIds.employeePrivate.has(id);
    const dirData = this.buildEmployeeDirectoryFields(emp, uid, id);
    const privData = this.buildEmployeePrivateFields(emp, uid, id);

    try {
      if (mode === 'kpi' && dirExists) {
        await updateDoc(dirRef, {
          kpiScore: dirData.kpiScore,
          grade: dirData.grade,
          competencies: dirData.competencies,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      if (mode === 'payroll' && dirExists && privExists) {
        await updateDoc(privRef, {
          baseSalary: privData.baseSalary,
          allowance: privData.allowance,
          otPay: privData.otPay,
          socialSecurity: privData.socialSecurity,
          pvdDeduction: privData.pvdDeduction,
          taxDeduction: privData.taxDeduction,
          bankAccountMasked: privData.bankAccountMasked,
          updatedAt: serverTimestamp(),
        });
        return;
      }

      const batch = writeBatch(db);
      if (dirExists) {
        batch.update(dirRef, {
          name: dirData.name,
          position: dirData.position,
          department: dirData.department,
          status: dirData.status,
          statusType: dirData.statusType,
          workMode: dirData.workMode,
          employmentType: dirData.employmentType,
          manager: dirData.manager,
          initials: dirData.initials,
          avatarColor: dirData.avatarColor,
          education: dirData.education,
          resignationApproved: dirData.resignationApproved,
          leaveQuota: dirData.leaveQuota,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(dirRef, {
          ...dirData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      if (privExists) {
        batch.update(privRef, {
          email: privData.email,
          phone: privData.phone,
          nationalId: privData.nationalId,
          nationalIdMasked: privData.nationalIdMasked,
          bankAccountMasked: privData.bankAccountMasked,
          baseSalary: privData.baseSalary,
          allowance: privData.allowance,
          otPay: privData.otPay,
          socialSecurity: privData.socialSecurity,
          pvdDeduction: privData.pvdDeduction,
          taxDeduction: privData.taxDeduction,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(privRef, {
          ...privData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      this.knownIds.employees.add(id);
      this.knownIds.employeePrivate.add(id);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `${dirPath} + ${privPath}`);
    }
  }

  public async deleteEmployee(empId: string, orgStats?: Record<string, unknown>): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(empId, 'EMP');
    const dirPath = `workspaces/${uid}/employees/${id}`;
    try {
      const batch = writeBatch(db);
      if (this.knownIds.employees.has(id)) {
        batch.delete(doc(db, 'workspaces', uid, 'employees', id));
      }
      if (this.knownIds.employeePrivate.has(id)) {
        batch.delete(doc(db, 'workspaces', uid, 'employeePrivate', id));
      }
      const marker = `emp:${id}`;
      if (!this.deletedIds.includes(marker) && this.deletedIds.length < 100) {
        this.deletedIds.push(marker);
      }
      const wsPatch: Record<string, unknown> = {
        deletedIds: this.deletedIds.slice(0, 100),
        updatedAt: serverTimestamp(),
      };
      if (orgStats && typeof orgStats.totalEmployees === 'number') {
        wsPatch.totalEmployees = clampNum(orgStats.totalEmployees, 0, 1000000, 1);
      }
      batch.update(doc(db, 'workspaces', uid), wsPatch);
      await batch.commit();
      this.knownIds.employees.delete(id);
      this.knownIds.employeePrivate.delete(id);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, dirPath);
    }
  }

  public async saveAttendanceLog(log: Record<string, unknown>, isCheckOut = false): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(log.id, 'ATT');
    const path = `workspaces/${uid}/attendanceLogs/${id}`;
    const ref = doc(db, 'workspaces', uid, 'attendanceLogs', id);

    try {
      if (isCheckOut && this.knownIds.attendanceLogs.has(id)) {
        await updateDoc(ref, {
          checkOut: clampString(log.checkOut, 30, '-'),
          hours: clampString(log.hours, 80, 'ครบเวลา'),
          status: clampString(log.status, 80, 'ลงเวลาออกงานแล้ว'),
          statusType: pickEnum<SimpleStatusType>(log.statusType, VALID_SIMPLE_STATUS_TYPES, 'success'),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id,
          workspaceId: uid,
          ownerId: uid,
          empId: sanitizeId(log.empId, 'EMP'),
          name: clampString(log.name, 120, 'พนักงาน'),
          department: clampString(log.department, 120, 'ทั่วไป'),
          date: clampString(log.date, 60, '28 ธ.ค. 2569'),
          checkIn: clampString(log.checkIn, 30, '09:00'),
          checkInMs: clampNum(log.checkInMs, 0, 9999999999999, Date.now()),
          checkOut: clampString(log.checkOut, 30, '-'),
          hours: clampString(log.hours, 80, 'กำลังปฏิบัติงาน'),
          mode: clampString(log.mode, 120, 'สำนักงานใหญ่'),
          status: clampString(log.status, 80, 'ตรงเวลา'),
          statusType: pickEnum<SimpleStatusType>(log.statusType, VALID_SIMPLE_STATUS_TYPES, 'success'),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        this.knownIds.attendanceLogs.add(id);
      }
    } catch (error) {
      handleFirestoreError(error, isCheckOut ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  }

  public async deleteAttendanceLog(logId: string): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(logId, 'ATT');
    const path = `workspaces/${uid}/attendanceLogs/${id}`;
    try {
      if (this.knownIds.attendanceLogs.has(id)) {
        await deleteDoc(doc(db, 'workspaces', uid, 'attendanceLogs', id));
        this.knownIds.attendanceLogs.delete(id);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  public async saveLeaveRequest(req: Record<string, unknown>, isApproval = false): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(req.id, 'LV');
    const path = `workspaces/${uid}/leaveRequests/${id}`;
    const ref = doc(db, 'workspaces', uid, 'leaveRequests', id);

    try {
      if (isApproval && this.knownIds.leaveRequests.has(id)) {
        await updateDoc(ref, {
          status: pickEnum<LeaveStatus>(req.status, VALID_LEAVE_STATUSES, 'อนุมัติแล้ว'),
          statusType: pickEnum<LeaveStatusType>(req.statusType, VALID_LEAVE_STATUS_TYPES, 'success'),
          approverNote: clampOptionalString(req.approverNote, 400),
          step: clampNum(req.step, 0, 3, 3),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id,
          workspaceId: uid,
          ownerId: uid,
          empId: sanitizeId(req.empId, 'EMP'),
          empName: clampString(req.empName, 120, 'พนักงาน'),
          department: clampString(req.department, 120, 'ทั่วไป'),
          leaveType: clampString(req.leaveType, 120, 'ลาพักร้อน'),
          isResignation: Boolean(req.isResignation),
          startDate: clampString(req.startDate, 40, '2026-12-28'),
          endDate: clampString(req.endDate, 40, '2026-12-28'),
          dateDisplay: clampString(req.dateDisplay, 120, '28 ธ.ค. 2569'),
          days: clampNum(req.days, 0, 365, 1),
          reason: clampString(req.reason, 600, '-'),
          status: pickEnum<LeaveStatus>(req.status, VALID_LEAVE_STATUSES, 'รออนุมัติ'),
          statusType: pickEnum<LeaveStatusType>(req.statusType, VALID_LEAVE_STATUS_TYPES, 'warning'),
          submittedAt: clampString(req.submittedAt, 60, 'เมื่อสักครู่'),
          approverNote: clampOptionalString(req.approverNote, 400),
          step: clampNum(req.step, 0, 3, 2),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        this.knownIds.leaveRequests.add(id);
      }
    } catch (error) {
      handleFirestoreError(error, isApproval ? OperationType.UPDATE : OperationType.CREATE, path);
    }
  }

  public async saveBenefit(benefit: Record<string, unknown>): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(benefit.id, 'BEN');
    const path = `workspaces/${uid}/benefits/${id}`;
    const ref = doc(db, 'workspaces', uid, 'benefits', id);

    try {
      if (this.knownIds.benefits.has(id)) {
        await updateDoc(ref, {
          category: clampString(benefit.category, 120, 'สวัสดิการ'),
          title: clampString(benefit.title, 160, 'รายการสวัสดิการ'),
          coverage: clampString(benefit.coverage, 300, '-'),
          remaining: clampString(benefit.remaining, 120, '-'),
          badge: clampString(benefit.badge, 60, 'สิทธิ์พนักงาน'),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id,
          workspaceId: uid,
          ownerId: uid,
          category: clampString(benefit.category, 120, 'สวัสดิการ'),
          title: clampString(benefit.title, 160, 'รายการสวัสดิการ'),
          coverage: clampString(benefit.coverage, 300, '-'),
          remaining: clampString(benefit.remaining, 120, '-'),
          badge: clampString(benefit.badge, 60, 'สิทธิ์พนักงาน'),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        this.knownIds.benefits.add(id);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  public async deleteBenefit(benefitId: string): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(benefitId, 'BEN');
    const path = `workspaces/${uid}/benefits/${id}`;
    try {
      const batch = writeBatch(db);
      if (this.knownIds.benefits.has(id)) {
        batch.delete(doc(db, 'workspaces', uid, 'benefits', id));
      }
      const marker = `ben:${id}`;
      if (!this.deletedIds.includes(marker) && this.deletedIds.length < 100) {
        this.deletedIds.push(marker);
      }
      batch.update(doc(db, 'workspaces', uid), {
        deletedIds: this.deletedIds.slice(0, 100),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      this.knownIds.benefits.delete(id);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  private buildJobPositionFields(job: Record<string, unknown>, uid: string, id: string) {
    const stages = (job.stages as Record<string, unknown>) || {};
    return {
      id,
      workspaceId: uid,
      ownerId: uid,
      title: clampString(job.title, 160, 'ตำแหน่งงาน'),
      department: clampString(job.department, 120, 'ทั่วไป'),
      headcount: clampNum(job.headcount, 1, 1000, 1),
      applicants: clampNum(job.applicants, 0, 100000, 0),
      salaryRange: clampString(job.salaryRange, 120, 'ตามตกลง'),
      urgency: clampString(job.urgency, 60, 'ปกติ'),
      urgencyType: pickEnum<SimpleStatusType>(job.urgencyType, VALID_SIMPLE_STATUS_TYPES, 'info'),
      stages: {
        applied: clampNum(stages.applied, 0, 100000, 0),
        screening: clampNum(stages.screening, 0, 100000, 0),
        interview: clampNum(stages.interview, 0, 100000, 0),
        offer: clampNum(stages.offer, 0, 100000, 0),
        hired: clampNum(stages.hired, 0, 100000, 0),
      },
    };
  }

  public async saveJobPosition(job: Record<string, unknown>): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(job.id, 'JOB');
    const path = `workspaces/${uid}/jobPositions/${id}`;
    const ref = doc(db, 'workspaces', uid, 'jobPositions', id);
    const data = this.buildJobPositionFields(job, uid, id);

    try {
      if (this.knownIds.jobPositions.has(id)) {
        await updateDoc(ref, {
          title: data.title,
          department: data.department,
          headcount: data.headcount,
          salaryRange: data.salaryRange,
          urgency: data.urgency,
          urgencyType: data.urgencyType,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        this.knownIds.jobPositions.add(id);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  public async submitApplicantAtomic(
    applicant: Record<string, unknown>,
    job: Record<string, unknown>,
  ): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const jobId = sanitizeId(job.id ?? applicant.jobId, 'JOB');
    const appId = sanitizeId(applicant.id, 'APP');
    const appPath = `workspaces/${uid}/applicants/${appId}`;
    const jobRef = doc(db, 'workspaces', uid, 'jobPositions', jobId);
    const appRef = doc(db, 'workspaces', uid, 'applicants', appId);
    const jobData = this.buildJobPositionFields(job, uid, jobId);

    try {
      const batch = writeBatch(db);
      if (this.knownIds.jobPositions.has(jobId)) {
        batch.update(jobRef, {
          applicants: jobData.applicants,
          stages: jobData.stages,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(jobRef, {
          ...jobData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(appRef, {
        id: appId,
        workspaceId: uid,
        ownerId: uid,
        jobId,
        jobTitle: clampString(applicant.jobTitle ?? jobData.title, 160, 'ตำแหน่งทั่วไป'),
        department: clampString(applicant.department ?? jobData.department, 120, '-'),
        fullName: clampString(applicant.fullName, 120, 'ผู้สมัครงาน'),
        phone: clampString(applicant.phone, 40, '000-000-0000'),
        email: clampString(applicant.email, 200, 'candidate@example.com'),
        experienceYears: clampNum(applicant.experienceYears, 0, 60, 0),
        education: clampString(applicant.education, 120, 'ปริญญาตรี'),
        intro: clampOptionalString(applicant.intro, 1000),
        appliedAt: clampString(applicant.appliedAt, 60, '28 ธ.ค. 2569'),
        stage: clampString(applicant.stage, 60, 'สมัครใหม่'),
        stageType: pickEnum<SimpleStatusType>(applicant.stageType, VALID_SIMPLE_STATUS_TYPES, 'info'),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      this.knownIds.jobPositions.add(jobId);
      this.knownIds.applicants.add(appId);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, appPath);
    }
  }

  public async saveAnnouncement(ann: Record<string, unknown>): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(ann.id, 'ANN');
    const path = `workspaces/${uid}/announcements/${id}`;
    const ref = doc(db, 'workspaces', uid, 'announcements', id);

    try {
      if (this.knownIds.announcements.has(id)) {
        await updateDoc(ref, {
          title: clampString(ann.title, 200, 'ประกาศองค์กร'),
          category: clampString(ann.category, 80, 'นโยบายองค์กร'),
          badgeType: pickEnum<SimpleStatusType>(ann.badgeType, VALID_SIMPLE_STATUS_TYPES, 'info'),
          pinned: Boolean(ann.pinned),
          summary: clampString(ann.summary, 2000, '-'),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id,
          workspaceId: uid,
          ownerId: uid,
          title: clampString(ann.title, 200, 'ประกาศองค์กร'),
          category: clampString(ann.category, 80, 'นโยบายองค์กร'),
          badgeType: pickEnum<SimpleStatusType>(ann.badgeType, VALID_SIMPLE_STATUS_TYPES, 'info'),
          pinned: Boolean(ann.pinned),
          date: clampString(ann.date, 60, '28 ธ.ค. 2569'),
          author: clampString(ann.author, 120, 'ฝ่ายทรัพยากรมนุษย์ (HR)'),
          summary: clampString(ann.summary, 2000, '-'),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        this.knownIds.announcements.add(id);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  public async deleteAnnouncement(annId: string): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(annId, 'ANN');
    const path = `workspaces/${uid}/announcements/${id}`;
    try {
      const batch = writeBatch(db);
      if (this.knownIds.announcements.has(id)) {
        batch.delete(doc(db, 'workspaces', uid, 'announcements', id));
      }
      const marker = `ann:${id}`;
      if (!this.deletedIds.includes(marker) && this.deletedIds.length < 100) {
        this.deletedIds.push(marker);
      }
      batch.update(doc(db, 'workspaces', uid), {
        deletedIds: this.deletedIds.slice(0, 100),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      this.knownIds.announcements.delete(id);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }

  public async saveNotification(notif: Record<string, unknown>, markReadOnly = false): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const id = sanitizeId(notif.id, 'N');
    const path = `workspaces/${uid}/notifications/${id}`;
    const ref = doc(db, 'workspaces', uid, 'notifications', id);

    try {
      if (markReadOnly && this.knownIds.notifications.has(id)) {
        await updateDoc(ref, {
          unread: Boolean(notif.unread),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          id,
          workspaceId: uid,
          ownerId: uid,
          category: pickEnum<NotifCategory>(notif.category, VALID_NOTIF_CATEGORIES, 'announcement'),
          title: clampString(notif.title, 200, 'การแจ้งเตือน'),
          desc: clampString(notif.desc, 400, '-'),
          time: clampString(notif.time, 60, 'เมื่อสักครู่'),
          unread: Boolean(notif.unread),
          targetView: pickEnum<TargetView>(notif.targetView, VALID_TARGET_VIEWS, 'dashboard'),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        this.knownIds.notifications.add(id);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }

  public async saveWorkspaceStats(orgStats: Record<string, unknown>): Promise<void> {
    if (!this.isSignedIn()) return;
    const uid = this.requireUid();
    const path = `workspaces/${uid}`;
    try {
      await updateDoc(doc(db, 'workspaces', uid), {
        totalEmployees: clampNum(orgStats.totalEmployees, 0, 1000000, 248),
        presentToday: clampNum(orgStats.presentToday, 0, 1000000, 229),
        onLeaveToday: clampNum(orgStats.onLeaveToday, 0, 1000000, 14),
        absentOrLate: clampNum(orgStats.absentOrLate, 0, 1000000, 5),
        wfhToday: clampNum(orgStats.wfhToday, 0, 1000000, 42),
        openPositions: clampNum(orgStats.openPositions, 0, 100000, 12),
        monthlyPayrollTotal: clampNum(orgStats.monthlyPayrollTotal, 0, 10000000000, 14850000),
        retentionRate: clampNum(orgStats.retentionRate, 0, 100, 96.4),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

const bridge = new SmartHRFirebaseBridge();
(window as unknown as { SmartHRFirebase?: SmartHRFirebaseBridge }).SmartHRFirebase = bridge;
window.dispatchEvent(new CustomEvent('smarthr-firebase-ready', { detail: bridge }));
