/**
 * Dirty Dozen Security Rule Verification Spec for VeriCost.
 * Intended for execution with @firebase/rules-unit-testing against Firestore Emulator.
 */

export interface DirtyDozenCase {
  id: string;
  name: string;
  collection: string;
  operation: 'create' | 'update' | 'get' | 'list';
  expected: 'PERMISSION_DENIED';
  description: string;
  payload: Record<string, unknown>;
}

export const dirtyDozenCases: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    name: 'Identity Spoofing on DeliveryNote Create',
    collection: 'deliveryNotes',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Attacker tries to create a delivery note claiming victim UID as ownerId.',
    payload: { ownerId: 'victim-uid', sjNumber: 'SJ-001', status: 'Perlu Cek' },
  },
  {
    id: 'DD-02',
    name: 'Shadow Field Injection',
    collection: 'deliveryNotes',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Payload includes unauthorized extra field isApproved.',
    payload: { ownerId: 'attacker-uid', sjNumber: 'SJ-002', isApproved: true },
  },
  {
    id: 'DD-03',
    name: 'Orphaned Anomaly Creation',
    collection: 'anomalies',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Anomaly references non-existent deliveryNoteId.',
    payload: { ownerId: 'attacker-uid', deliveryNoteId: 'does-not-exist', status: 'Terdeteksi' },
  },
  {
    id: 'DD-04',
    name: 'Cross-Tenant Anomaly Link',
    collection: 'anomalies',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Anomaly references deliveryNote owned by another user.',
    payload: { ownerId: 'attacker-uid', deliveryNoteId: 'victim-note-1', status: 'Terdeteksi' },
  },
  {
    id: 'DD-05',
    name: 'ID Poisoning',
    collection: 'deliveryNotes',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Document ID contains disallowed characters or exceeds 128 chars.',
    payload: { docId: '../admin;drop', ownerId: 'attacker-uid' },
  },
  {
    id: 'DD-06',
    name: 'String Resource Exhaustion',
    collection: 'deliveryNotes',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'sjNumber exceeds 64-character boundary.',
    payload: { sjNumber: 'A'.repeat(500) },
  },
  {
    id: 'DD-07',
    name: 'Client Timestamp Forgery',
    collection: 'findings',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'createdAt is a forged past date rather than request.time.',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 'DD-08',
    name: 'Immutable Owner Tampering',
    collection: 'findings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Attempting to change ownerId or findingCode on update.',
    payload: { ownerId: 'other-uid', findingCode: 'FND-999' },
  },
  {
    id: 'DD-09',
    name: 'Terminal State Bypass on Finding',
    collection: 'findings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Non-admin tries to modify a Finding whose status is already Selesai.',
    payload: { status: 'Terbuka', savedAmount: 0 },
  },
  {
    id: 'DD-10',
    name: 'Value Poisoning on Update',
    collection: 'deliveryNotes',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    description: 'Updating status with invalid enum or non-string value.',
    payload: { status: true },
  },
  {
    id: 'DD-11',
    name: 'Unverified Email Spoofing',
    collection: 'deliveryNotes',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'Write attempted with email_verified set to false.',
    payload: { authEmailVerified: false },
  },
  {
    id: 'DD-12',
    name: 'Array Overflow on AnalystRecap',
    collection: 'analystRecaps',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    description: 'keyRisks array exceeds maximum size of 8 elements.',
    payload: { keyRisks: Array.from({ length: 20 }, (_, i) => `Risk ${i}`) },
  },
];
