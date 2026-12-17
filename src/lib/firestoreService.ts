import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  ANOMALY_SEVERITIES,
  ANOMALY_STATUSES,
  ANOMALY_TYPES,
  BLUEPRINT_LIMITS,
  clampNonNegativeNumber,
  clampNumber,
  clampString,
  COST_CATEGORIES,
  DELIVERY_NOTE_STATUSES,
  FINDING_SEVERITIES,
  FINDING_STATUSES,
  normalizeEnum,
  type AnalystRecapInput,
  type AnomalyInput,
  type AnomalyStatus,
  type DeliveryNoteInput,
  type DeliveryNoteStatus,
  type FindingInput,
  type FindingStatus,
} from '../types/costControl';

function sanitizeDeliveryNote(ownerId: string, input: DeliveryNoteInput) {
  const poQty = clampNonNegativeNumber(input.poQty);
  const sjQty = clampNonNegativeNumber(input.sjQty);
  const poUnitPrice = clampNonNegativeNumber(input.poUnitPrice);
  const sjUnitPrice = clampNonNegativeNumber(input.sjUnitPrice);
  const poTotal = clampNonNegativeNumber(poQty * poUnitPrice);
  const sjTotal = clampNonNegativeNumber(sjQty * sjUnitPrice);
  const varianceAmount = clampNumber(sjTotal - poTotal);

  return {
    ownerId: clampString(ownerId, BLUEPRINT_LIMITS.ownerIdMax),
    sjNumber: clampString(input.sjNumber, BLUEPRINT_LIMITS.sjNumberMax, 'SJ-BARU'),
    poNumber: clampString(input.poNumber, BLUEPRINT_LIMITS.poNumberMax, 'PO-BARU'),
    date: clampString(input.date, BLUEPRINT_LIMITS.dateMax, new Date().toISOString().slice(0, 10)),
    poDate: clampString(
      input.poDate,
      BLUEPRINT_LIMITS.dateMax,
      new Date().toISOString().slice(0, 10)
    ),
    vendor: clampString(input.vendor, BLUEPRINT_LIMITS.vendorMax, 'Vendor'),
    project: clampString(input.project, BLUEPRINT_LIMITS.projectMax, 'Proyek'),
    itemName: clampString(input.itemName, BLUEPRINT_LIMITS.itemNameMax, 'Item'),
    category: normalizeEnum(input.category, COST_CATEGORIES, 'Material'),
    unit: clampString(input.unit, BLUEPRINT_LIMITS.unitMax, 'Unit'),
    poQty,
    sjQty,
    poUnitPrice,
    sjUnitPrice,
    poTotal,
    sjTotal,
    varianceAmount,
    analystName: clampString(input.analystName, BLUEPRINT_LIMITS.analystNameMax, 'Tim Cost Control'),
    status: normalizeEnum(input.status, DELIVERY_NOTE_STATUSES, 'Perlu Cek'),
    notes: clampString(input.notes, BLUEPRINT_LIMITS.notesMax, ''),
  };
}

export async function createDeliveryNote(ownerId: string, input: DeliveryNoteInput): Promise<string> {
  const path = 'deliveryNotes';
  try {
    const clean = sanitizeDeliveryNote(ownerId, input);
    const ref = await addDoc(collection(db, path), {
      ...clean,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateDeliveryNoteStatus(
  noteId: string,
  status: DeliveryNoteStatus,
  notes: string
): Promise<void> {
  const path = `deliveryNotes/${noteId}`;
  try {
    await updateDoc(doc(db, 'deliveryNotes', noteId), {
      status: normalizeEnum(status, DELIVERY_NOTE_STATUSES, 'Perlu Cek'),
      notes: clampString(notes, BLUEPRINT_LIMITS.notesMax, ''),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDeliveryNoteFull(
  noteId: string,
  ownerId: string,
  input: DeliveryNoteInput
): Promise<void> {
  const path = `deliveryNotes/${noteId}`;
  try {
    const clean = sanitizeDeliveryNote(ownerId, input);
    const { ownerId: _omitOwner, ...editableFields } = clean;
    void _omitOwner;
    await updateDoc(doc(db, 'deliveryNotes', noteId), {
      ...editableFields,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteDeliveryNote(noteId: string): Promise<void> {
  const path = `deliveryNotes/${noteId}`;
  try {
    await deleteDoc(doc(db, 'deliveryNotes', noteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createAnomaly(ownerId: string, input: AnomalyInput): Promise<string> {
  const path = 'anomalies';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId: clampString(ownerId, BLUEPRINT_LIMITS.ownerIdMax),
      deliveryNoteId: clampString(input.deliveryNoteId, BLUEPRINT_LIMITS.ownerIdMax),
      sjNumber: clampString(input.sjNumber, BLUEPRINT_LIMITS.sjNumberMax, 'SJ'),
      vendor: clampString(input.vendor, BLUEPRINT_LIMITS.vendorMax, 'Vendor'),
      project: clampString(input.project, BLUEPRINT_LIMITS.projectMax, 'Proyek'),
      anomalyType: normalizeEnum(input.anomalyType, ANOMALY_TYPES, 'Overbudget Biaya'),
      severity: normalizeEnum(input.severity, ANOMALY_SEVERITIES, 'Sedang'),
      financialImpact: clampNonNegativeNumber(input.financialImpact),
      description: clampString(
        input.description,
        BLUEPRINT_LIMITS.descriptionMax,
        'Anomali terdeteksi pada verifikasi surat jalan.'
      ),
      recommendation: clampString(
        input.recommendation,
        BLUEPRINT_LIMITS.recommendationMax,
        'Lakukan verifikasi ulang dengan vendor dan procurement.'
      ),
      source: input.source === 'Analisa AI' ? 'Analisa AI' : 'Aturan Sistem',
      status: normalizeEnum(input.status, ANOMALY_STATUSES, 'Terdeteksi'),
      analystName: clampString(input.analystName, BLUEPRINT_LIMITS.analystNameMax, 'Tim Cost Control'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateAnomalyStatus(anomalyId: string, status: AnomalyStatus): Promise<void> {
  const path = `anomalies/${anomalyId}`;
  try {
    await updateDoc(doc(db, 'anomalies', anomalyId), {
      status: normalizeEnum(status, ANOMALY_STATUSES, 'Ditinjau'),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAnomaly(anomalyId: string): Promise<void> {
  const path = `anomalies/${anomalyId}`;
  try {
    await deleteDoc(doc(db, 'anomalies', anomalyId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createFinding(ownerId: string, input: FindingInput): Promise<string> {
  const path = 'findings';
  try {
    const ref = await addDoc(collection(db, path), {
      ownerId: clampString(ownerId, BLUEPRINT_LIMITS.ownerIdMax),
      findingCode: clampString(input.findingCode, BLUEPRINT_LIMITS.findingCodeMax, 'FND-001'),
      deliveryNoteId: clampString(input.deliveryNoteId, BLUEPRINT_LIMITS.ownerIdMax),
      sjNumber: clampString(input.sjNumber, BLUEPRINT_LIMITS.sjNumberMax, 'SJ'),
      title: clampString(input.title, BLUEPRINT_LIMITS.titleMax, 'Temuan Audit Cost Control'),
      vendor: clampString(input.vendor, BLUEPRINT_LIMITS.vendorMax, 'Vendor'),
      project: clampString(input.project, BLUEPRINT_LIMITS.projectMax, 'Proyek'),
      severity: normalizeEnum(input.severity, FINDING_SEVERITIES, 'Mayor'),
      financialImpact: clampNonNegativeNumber(input.financialImpact),
      savedAmount: clampNonNegativeNumber(input.savedAmount),
      rootCause: clampString(
        input.rootCause,
        BLUEPRINT_LIMITS.rootCauseMax,
        'Belum ditentukan akar masalah.'
      ),
      actionPlan: clampString(
        input.actionPlan,
        BLUEPRINT_LIMITS.actionPlanMax,
        'Lakukan investigasi dan klarifikasi ke vendor.'
      ),
      analystName: clampString(input.analystName, BLUEPRINT_LIMITS.analystNameMax, 'Tim Cost Control'),
      dueDate: clampString(
        input.dueDate,
        BLUEPRINT_LIMITS.dateMax,
        new Date().toISOString().slice(0, 10)
      ),
      status: normalizeEnum(input.status, FINDING_STATUSES, 'Terbuka'),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateFindingProgress(
  findingId: string,
  status: FindingStatus,
  savedAmount: number
): Promise<void> {
  const path = `findings/${findingId}`;
  try {
    await updateDoc(doc(db, 'findings', findingId), {
      status: normalizeEnum(status, FINDING_STATUSES, 'Investigasi'),
      savedAmount: clampNonNegativeNumber(savedAmount),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteFinding(findingId: string): Promise<void> {
  const path = `findings/${findingId}`;
  try {
    await deleteDoc(doc(db, 'findings', findingId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createAnalystRecap(ownerId: string, input: AnalystRecapInput): Promise<string> {
  const path = 'analystRecaps';
  try {
    const cleanRisks = (input.keyRisks || [])
      .map((s) => clampString(s, BLUEPRINT_LIMITS.recapListItemMax))
      .filter(Boolean)
      .slice(0, BLUEPRINT_LIMITS.recapListMaxItems);
    const cleanRecs = (input.recommendations || [])
      .map((s) => clampString(s, BLUEPRINT_LIMITS.recapListItemMax))
      .filter(Boolean)
      .slice(0, BLUEPRINT_LIMITS.recapListMaxItems);

    const ref = await addDoc(collection(db, path), {
      ownerId: clampString(ownerId, BLUEPRINT_LIMITS.ownerIdMax),
      title: clampString(input.title, BLUEPRINT_LIMITS.titleMax, 'Rekap Data Analyst Cost Control'),
      periodLabel: clampString(input.periodLabel, BLUEPRINT_LIMITS.periodLabelMax, 'Periode Berjalan'),
      analystScope: clampString(input.analystScope, BLUEPRINT_LIMITS.analystNameMax, 'Semua Analyst'),
      totalNotes: clampNonNegativeNumber(input.totalNotes),
      anomalyCount: clampNonNegativeNumber(input.anomalyCount),
      findingCount: clampNonNegativeNumber(input.findingCount),
      totalPoValue: clampNonNegativeNumber(input.totalPoValue),
      totalSjValue: clampNonNegativeNumber(input.totalSjValue),
      totalVariance: clampNumber(input.totalVariance),
      totalSaved: clampNonNegativeNumber(input.totalSaved),
      executiveSummary: clampString(
        input.executiveSummary,
        BLUEPRINT_LIMITS.executiveSummaryMax,
        'Ringkasan eksekutif cost control.'
      ),
      keyRisks: cleanRisks,
      recommendations: cleanRecs,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ref.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteAnalystRecap(recapId: string): Promise<void> {
  const path = `analystRecaps/${recapId}`;
  try {
    await deleteDoc(doc(db, 'analystRecaps', recapId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Batch-inserts up to 10 Delivery Notes safely.
 */
export async function batchCreateDeliveryNotes(
  ownerId: string,
  inputs: DeliveryNoteInput[]
): Promise<string[]> {
  const path = 'deliveryNotes';
  try {
    const batch = writeBatch(db);
    const createdIds: string[] = [];
    for (const input of inputs.slice(0, 25)) {
      const ref = doc(collection(db, path));
      const clean = sanitizeDeliveryNote(ownerId, input);
      batch.set(ref, {
        ...clean,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      createdIds.push(ref.id);
    }
    await batch.commit();
    return createdIds;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
