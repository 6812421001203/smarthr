/**
 * Phase 0: Payload-First Security TDD Suite for SmartHR Manager Firestore Rules
 * Verifies all 12 "Dirty Dozen" adversarial payloads are rejected with PERMISSION_DENIED.
 *
 * Run against Firebase Emulator Suite when available:
 *   firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  path: string;
  auth: {
    uid: string;
    email?: string;
    email_verified?: boolean;
  } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated Applicant Write',
    operation: 'create',
    path: '/workspaces/owner-1/applicants/APP-2026-999',
    auth: null,
    payload: {
      id: 'APP-2026-999',
      workspaceId: 'owner-1',
      ownerId: 'owner-1',
      jobId: 'JOB-01',
      fullName: 'Anonymous Bot'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 2,
    name: 'Email Spoofing Admin with email_verified=false',
    operation: 'get',
    path: '/workspaces/victim-1/employeePrivate/EMP-001',
    auth: {
      uid: 'attacker-1',
      email: 'chisanuphong2020@gmail.com',
      email_verified: false
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 3,
    name: 'Privilege Escalation via Self-Assigned HR Role',
    operation: 'create',
    path: '/users/attacker-1',
    auth: {
      uid: 'attacker-1',
      email: 'attacker@example.com',
      email_verified: true
    },
    payload: {
      uid: 'attacker-1',
      displayName: 'Attacker',
      role: 'hr'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 4,
    name: 'Shadow Field Injection on Announcement',
    operation: 'create',
    path: '/workspaces/owner-1/announcements/ANN-999',
    auth: {
      uid: 'owner-1',
      email: 'owner@example.com',
      email_verified: true
    },
    payload: {
      id: 'ANN-999',
      workspaceId: 'owner-1',
      ownerId: 'owner-1',
      title: 'Legit Title',
      category: 'นโยบายองค์กร',
      badgeType: 'info',
      pinned: false,
      date: '28 ธ.ค. 2569',
      author: 'HR',
      summary: 'Body',
      isVerified: true
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 5,
    name: 'Cross-Tenant Employee Private PII Read',
    operation: 'get',
    path: '/workspaces/victim-1/employeePrivate/EMP-001',
    auth: {
      uid: 'attacker-2',
      email: 'other@example.com',
      email_verified: true
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 6,
    name: 'Identity Spoofing via Foreign ownerId',
    operation: 'create',
    path: '/workspaces/owner-1/employees/EMP-999',
    auth: {
      uid: 'owner-1',
      email: 'owner@example.com',
      email_verified: true
    },
    payload: {
      id: 'EMP-999',
      workspaceId: 'owner-1',
      ownerId: 'victim-1',
      name: 'Spoofed'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 7,
    name: 'Path ID Poisoning (Overlong Invalid Document ID)',
    operation: 'create',
    path: `/workspaces/owner-1/employees/${'X'.repeat(200)}`,
    auth: {
      uid: 'owner-1',
      email: 'owner@example.com',
      email_verified: true
    },
    payload: {
      id: 'X'.repeat(200),
      workspaceId: 'owner-1',
      ownerId: 'owner-1'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 8,
    name: 'Terminal State Bypass on Approved Leave Request',
    operation: 'update',
    path: '/workspaces/owner-1/leaveRequests/LV-2026-084',
    auth: {
      uid: 'owner-1',
      email: 'owner@example.com',
      email_verified: true
    },
    payload: {
      status: 'รออนุมัติ',
      statusType: 'warning',
      step: 2
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 9,
    name: 'Value Poisoning on Allowed Update Field',
    operation: 'update',
    path: '/workspaces/owner-1/employees/EMP-004',
    auth: {
      uid: 'owner-1',
      email: 'owner@example.com',
      email_verified: true
    },
    payload: {
      kpiScore: 'INVALID_STRING_SCORE',
      name: 'A'.repeat(400)
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 10,
    name: 'Orphaned Applicant Referencing Missing JobPosition',
    operation: 'create',
    path: '/workspaces/owner-1/applicants/APP-2026-888',
    auth: {
      uid: 'owner-1',
      email: 'owner@example.com',
      email_verified: true
    },
    payload: {
      id: 'APP-2026-888',
      workspaceId: 'owner-1',
      ownerId: 'owner-1',
      jobId: 'JOB-DOES-NOT-EXIST',
      jobTitle: 'Ghost Job',
      department: 'IT',
      fullName: 'Orphan Test',
      phone: '081-111-1111',
      email: 'orphan@example.com',
      experienceYears: 2,
      education: 'ปริญญาตรี',
      intro: 'Test',
      appliedAt: '28 ธ.ค. 2569',
      stage: 'สมัครใหม่',
      stageType: 'info'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 11,
    name: 'Temporal Forgery (Client Timestamp Instead of request.time)',
    operation: 'create',
    path: '/workspaces/owner-1/benefits/BEN-999',
    auth: {
      uid: 'owner-1',
      email: 'owner@example.com',
      email_verified: true
    },
    payload: {
      id: 'BEN-999',
      workspaceId: 'owner-1',
      ownerId: 'owner-1',
      category: 'Health',
      title: 'Backdated Benefit',
      coverage: 'Full',
      remaining: '100%',
      badge: 'Active',
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z'
    },
    expected: 'PERMISSION_DENIED'
  },
  {
    id: 12,
    name: 'Unbounded Array & Unauthorized Collection List',
    operation: 'list',
    path: '/workspaces/victim-1/employees',
    auth: {
      uid: 'attacker-2',
      email: 'other@example.com',
      email_verified: true
    },
    expected: 'PERMISSION_DENIED'
  }
];
