import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import type {
  AgentLog,
  AgentTrainingEntry,
  AuditLog,
  CaseDocument,
  CaseHearing,
  CaseStatus,
  CaseTask,
  ClientRecord,
  DeviceSession,
  DraftVersion,
  Firm,
  FirmInvite,
  FirmMember,
  FirmRole,
  InvoiceStatus,
  LegalAppointment,
  LegalCase,
  LegalDraft,
  LegalInvoice,
  TimelineEvent,
  UserProfile,
  YemeniLegislation,
} from '../types/legal.ts';

export function makeId(prefix = 'id'): string {
  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 14);
  return `${prefix}_${rand}`;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// --- User Profile & MFA ---
export async function getOrCreateUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
}): Promise<UserProfile> {
  const path = `users/${params.uid}`;
  try {
    const ref = doc(db, 'users', params.uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const profile: UserProfile = {
      uid: params.uid,
      email: params.email,
      displayName: params.displayName || params.email.split('@')[0],
      mfaEnabled: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, profile);
    return profile;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<Pick<UserProfile, 'displayName' | 'phone' | 'activeFirmId' | 'mfaEnabled' | 'mfaPinHash'>>
): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Firms & Members (Multi-Tenant Isolation) ---
export async function createLawFirm(params: {
  ownerUid: string;
  ownerEmail: string;
  ownerName: string;
  firmName: string;
  city: string;
  licenseNumber?: string;
  address?: string;
  phone?: string;
}): Promise<Firm> {
  const firmId = makeId('firm');
  const path = `firms/${firmId}`;
  try {
    const batch = writeBatch(db);
    const firmRef = doc(db, 'firms', firmId);
    const memberRef = doc(db, 'firms', firmId, 'members', params.ownerUid);
    const userRef = doc(db, 'users', params.ownerUid);
    const auditRef = doc(db, 'firms', firmId, 'auditLogs', makeId('audit'));

    const firmDoc: Firm = {
      id: firmId,
      name: params.firmName.trim(),
      city: params.city.trim(),
      ownerUid: params.ownerUid,
      ...(params.licenseNumber ? { licenseNumber: params.licenseNumber.trim() } : {}),
      ...(params.address ? { address: params.address.trim() } : {}),
      ...(params.phone ? { phone: params.phone.trim() } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const memberDoc: FirmMember = {
      uid: params.ownerUid,
      email: params.ownerEmail,
      displayName: params.ownerName,
      role: 'owner',
      status: 'active',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(firmRef, firmDoc);
    batch.set(memberRef, memberDoc);
    batch.update(userRef, { activeFirmId: firmId, updatedAt: serverTimestamp() });
    batch.set(auditRef, {
      id: auditRef.id,
      action: 'FIRM_CREATED',
      resourceType: 'firm',
      resourceId: firmId,
      actorUid: params.ownerUid,
      actorEmail: params.ownerEmail,
      details: `تأسيس مكتب المحاماة: ${firmDoc.name}`,
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return firmDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function getFirmDetails(firmId: string): Promise<Firm | null> {
  const path = `firms/${firmId}`;
  try {
    const snap = await getDoc(doc(db, 'firms', firmId));
    return snap.exists() ? (snap.data() as Firm) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function getOwnedFirms(ownerUid: string): Promise<Firm[]> {
  const path = 'firms';
  try {
    const q = query(collection(db, 'firms'), where('ownerUid', '==', ownerUid), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Firm);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getPendingInvitesForEmail(email: string): Promise<FirmInvite[]> {
  const path = 'invitesByCode';
  try {
    const q = query(
      collection(db, 'invitesByCode'),
      where('email', '==', email.trim().toLowerCase()),
      where('status', '==', 'pending'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as FirmInvite);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listFirmMembers(firmId: string): Promise<FirmMember[]> {
  const path = `firms/${firmId}/members`;
  try {
    const snap = await getDocs(query(collection(db, 'firms', firmId, 'members'), limit(50)));
    return snap.docs.map((d) => d.data() as FirmMember);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listFirmInvites(firmId: string): Promise<FirmInvite[]> {
  const path = `firms/${firmId}/invites`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'invites'), orderBy('createdAt', 'desc'), limit(50))
    );
    return snap.docs.map((d) => d.data() as FirmInvite);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createFirmInvite(params: {
  firmId: string;
  firmName: string;
  email: string;
  role: Exclude<FirmRole, 'owner'>;
  invitedByUid: string;
  invitedByEmail: string;
}): Promise<FirmInvite> {
  const inviteCode = makeId('inv').toUpperCase();
  const path = `firms/${params.firmId}/invites/${inviteCode}`;
  try {
    const batch = writeBatch(db);
    const inviteData: FirmInvite = {
      id: inviteCode,
      firmId: params.firmId,
      firmName: params.firmName,
      email: params.email.trim().toLowerCase(),
      role: params.role,
      inviteCode,
      invitedByUid: params.invitedByUid,
      status: 'pending',
      createdAt: serverTimestamp(),
    };
    const auditId = makeId('audit');
    batch.set(doc(db, 'firms', params.firmId, 'invites', inviteCode), inviteData);
    batch.set(doc(db, 'invitesByCode', inviteCode), inviteData);
    batch.set(doc(db, 'firms', params.firmId, 'auditLogs', auditId), {
      id: auditId,
      action: 'INVITE_SENT',
      resourceType: 'invite',
      resourceId: inviteCode,
      actorUid: params.invitedByUid,
      actorEmail: params.invitedByEmail,
      details: `دعوة عضو جديد (${inviteData.email}) بدور ${params.role}`,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return inviteData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function acceptFirmInvite(params: {
  inviteCode: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<string> {
  const cleanCode = params.inviteCode.trim();
  const path = `invitesByCode/${cleanCode}`;
  try {
    const invSnap = await getDoc(doc(db, 'invitesByCode', cleanCode));
    if (!invSnap.exists()) {
      throw new Error('رمز الدعوة غير موجود.');
    }
    const invite = invSnap.data() as FirmInvite;
    if (invite.status !== 'pending') {
      throw new Error('هذه الدعوة لم تعد صالحة.');
    }

    const batch = writeBatch(db);
    const memberRef = doc(db, 'firms', invite.firmId, 'members', params.uid);
    const invIndexRef = doc(db, 'invitesByCode', cleanCode);
    const firmInvRef = doc(db, 'firms', invite.firmId, 'invites', cleanCode);
    const userRef = doc(db, 'users', params.uid);

    batch.set(memberRef, {
      uid: params.uid,
      email: params.email,
      displayName: params.displayName,
      role: invite.role,
      status: 'active',
      inviteCode: cleanCode,
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.update(invIndexRef, { status: 'accepted' });
    batch.update(firmInvRef, { status: 'accepted' });
    batch.update(userRef, { activeFirmId: invite.firmId, updatedAt: serverTimestamp() });

    await batch.commit();
    return invite.firmId;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function updateMemberRoleOrStatus(params: {
  firmId: string;
  memberUid: string;
  role: Exclude<FirmRole, 'owner'>;
  status: 'active' | 'suspended';
  displayName: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const path = `firms/${params.firmId}/members/${params.memberUid}`;
  try {
    await updateDoc(doc(db, 'firms', params.firmId, 'members', params.memberUid), {
      role: params.role,
      status: params.status,
      displayName: params.displayName,
      updatedAt: serverTimestamp(),
    });
    await logAudit(params.firmId, {
      action: 'MEMBER_UPDATED',
      resourceType: 'member',
      resourceId: params.memberUid,
      actorUid: params.actorUid,
      actorEmail: params.actorEmail,
      details: `تعديل صلاحيات العضو إلى (${params.role}) والحالة (${params.status})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Sessions & Revocation ---
export async function registerDeviceSession(
  firmId: string,
  uid: string,
  sessionId: string,
  deviceName: string
): Promise<void> {
  const path = `firms/${firmId}/sessions/${sessionId}`;
  try {
    const ref = doc(db, 'firms', firmId, 'sessions', sessionId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existing = snap.data() as DeviceSession;
      if (existing.status === 'revoked') {
        throw new Error('SESSION_REVOKED');
      }
      await updateDoc(ref, { lastSeenAt: serverTimestamp() });
      return;
    }
    await setDoc(ref, {
      id: sessionId,
      uid,
      deviceName: deviceName.slice(0, 180),
      status: 'active',
      lastSeenAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'SESSION_REVOKED') throw err;
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function listDeviceSessions(firmId: string): Promise<DeviceSession[]> {
  const path = `firms/${firmId}/sessions`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'sessions'), orderBy('lastSeenAt', 'desc'), limit(40))
    );
    return snap.docs.map((d) => d.data() as DeviceSession);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function revokeDeviceSession(
  firmId: string,
  sessionId: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}/sessions/${sessionId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'sessions', sessionId), { status: 'revoked' });
    await logAudit(firmId, {
      action: 'SESSION_REVOKED',
      resourceType: 'session',
      resourceId: sessionId,
      actorUid,
      actorEmail,
      details: `إبطال جلسة الجهاز ${sessionId}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Clients ---
export async function listClients(firmId: string): Promise<ClientRecord[]> {
  const path = `firms/${firmId}/clients`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'clients'), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as ClientRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveClient(
  firmId: string,
  client: Omit<ClientRecord, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<ClientRecord> {
  const isNew = !client.id;
  const id = client.id || makeId('cli');
  const path = `firms/${firmId}/clients/${id}`;
  try {
    if (isNew) {
      const docData: ClientRecord = {
        ...client,
        id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'clients', id), docData);
      await logAudit(firmId, {
        action: 'CLIENT_CREATED',
        resourceType: 'client',
        resourceId: id,
        actorUid: client.createdByUid,
        actorEmail,
        details: `إضافة الموكل: ${client.fullName}`,
      });
      return docData;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'clients', id), {
        clientNumber: client.clientNumber,
        fullName: client.fullName,
        clientType: client.clientType,
        phone: client.phone ?? '',
        email: client.email ?? '',
        address: client.address ?? '',
        notes: client.notes ?? '',
        status: client.status,
        updatedAt: serverTimestamp(),
      });
      return { ...client, id } as ClientRecord;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

// --- Cases & Subcollections ---
export async function listCases(firmId: string): Promise<LegalCase[]> {
  const path = `firms/${firmId}/cases`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'cases'), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as LegalCase);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCase(
  firmId: string,
  legalCase: Omit<LegalCase, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorName: string,
  actorEmail: string
): Promise<LegalCase> {
  const isNew = !legalCase.id;
  const id = legalCase.id || makeId('case');
  const path = `firms/${firmId}/cases/${id}`;
  try {
    if (isNew) {
      const docData: LegalCase = {
        ...legalCase,
        id,
        parties: (legalCase.parties || []).slice(0, 10),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const batch = writeBatch(db);
      batch.set(doc(db, 'firms', firmId, 'cases', id), docData);
      const tlId = makeId('tl');
      batch.set(doc(db, 'firms', firmId, 'cases', id, 'timeline', tlId), {
        id: tlId,
        caseId: id,
        eventType: 'case_opened',
        summary: `فتح ملف القضية رقم ${legalCase.caseNumber}: ${legalCase.title}`,
        actorUid: legalCase.createdByUid,
        actorName,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      await logAudit(firmId, {
        action: 'CASE_CREATED',
        resourceType: 'case',
        resourceId: id,
        actorUid: legalCase.createdByUid,
        actorEmail,
        details: `تسجيل قضية: ${legalCase.caseNumber}`,
      });
      return docData;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'cases', id), {
        caseNumber: legalCase.caseNumber,
        title: legalCase.title,
        caseType: legalCase.caseType,
        court: legalCase.court,
        circuit: legalCase.circuit ?? '',
        parties: (legalCase.parties || []).slice(0, 10),
        clientId: legalCase.clientId,
        clientName: legalCase.clientName,
        leadLawyerUid: legalCase.leadLawyerUid,
        leadLawyerName: legalCase.leadLawyerName,
        registrationDate: legalCase.registrationDate,
        status: legalCase.status,
        factsSummary: legalCase.factsSummary ?? '',
        updatedAt: serverTimestamp(),
      });
      await addTimelineEvent(firmId, id, {
        eventType: 'case_updated',
        summary: `تحديث بيانات القضية (${legalCase.status})`,
        actorUid: legalCase.createdByUid,
        actorName,
      });
      return { ...legalCase, id } as LegalCase;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateCaseStatus(
  firmId: string,
  caseId: string,
  status: CaseStatus,
  actorUid: string,
  actorName: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId), {
      status,
      updatedAt: serverTimestamp(),
    });
    await addTimelineEvent(firmId, caseId, {
      eventType: 'status_changed',
      summary: `تغيير حالة القضية إلى: ${status}`,
      actorUid,
      actorName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addTimelineEvent(
  firmId: string,
  caseId: string,
  event: Omit<TimelineEvent, 'id' | 'caseId' | 'createdAt'>
): Promise<void> {
  const id = makeId('tl');
  const path = `firms/${firmId}/cases/${caseId}/timeline/${id}`;
  try {
    await setDoc(doc(db, 'firms', firmId, 'cases', caseId, 'timeline', id), {
      id,
      caseId,
      ...event,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadCaseBundle(firmId: string, caseId: string): Promise<{
  hearings: CaseHearing[];
  tasks: CaseTask[];
  documents: CaseDocument[];
  timeline: TimelineEvent[];
}> {
  const base = `firms/${firmId}/cases/${caseId}`;
  try {
    const [hSnap, tSnap, dSnap, tlSnap] = await Promise.all([
      getDocs(query(collection(db, base, 'hearings'), orderBy('hearingDate', 'asc'), limit(50))),
      getDocs(query(collection(db, base, 'tasks'), orderBy('createdAt', 'desc'), limit(50))),
      getDocs(query(collection(db, base, 'documents'), orderBy('createdAt', 'desc'), limit(50))),
      getDocs(query(collection(db, base, 'timeline'), orderBy('createdAt', 'desc'), limit(50))),
    ]);
    return {
      hearings: hSnap.docs.map((d) => d.data() as CaseHearing),
      tasks: tSnap.docs.map((d) => d.data() as CaseTask),
      documents: dSnap.docs.map((d) => d.data() as CaseDocument),
      timeline: tlSnap.docs.map((d) => d.data() as TimelineEvent),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, base);
  }
}

export async function addCaseHearing(
  firmId: string,
  caseId: string,
  hearing: Omit<CaseHearing, 'id' | 'caseId' | 'createdAt'>,
  actorName: string
): Promise<CaseHearing> {
  const id = makeId('hr');
  const path = `firms/${firmId}/cases/${caseId}/hearings/${id}`;
  try {
    const data: CaseHearing = { id, caseId, ...hearing, createdAt: serverTimestamp() };
    await setDoc(doc(db, 'firms', firmId, 'cases', caseId, 'hearings', id), data);
    await addTimelineEvent(firmId, caseId, {
      eventType: 'hearing_added',
      summary: `جدولة جلسة بتاريخ ${hearing.hearingDate}`,
      actorUid: hearing.createdByUid,
      actorName,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateCaseHearingStatus(
  firmId: string,
  caseId: string,
  hearingId: string,
  status: CaseHearing['status']
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/hearings/${hearingId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'hearings', hearingId), {
      status,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addCaseTask(
  firmId: string,
  caseId: string,
  task: Omit<CaseTask, 'id' | 'caseId' | 'createdAt' | 'updatedAt'>,
  actorName: string
): Promise<CaseTask> {
  const id = makeId('tsk');
  const path = `firms/${firmId}/cases/${caseId}/tasks/${id}`;
  try {
    const data: CaseTask = {
      id,
      caseId,
      ...task,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'firms', firmId, 'cases', caseId, 'tasks', id), data);
    await addTimelineEvent(firmId, caseId, {
      eventType: 'task_added',
      summary: `إضافة مهمة: ${task.title}`,
      actorUid: task.createdByUid,
      actorName,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function toggleCaseTaskStatus(
  firmId: string,
  caseId: string,
  taskId: string,
  status: CaseTask['status']
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'tasks', taskId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addCaseDocument(
  firmId: string,
  caseId: string,
  docInput: Omit<CaseDocument, 'id' | 'caseId' | 'createdAt'>
): Promise<CaseDocument> {
  const id = makeId('doc');
  const path = `firms/${firmId}/cases/${caseId}/documents/${id}`;
  try {
    const data: CaseDocument = {
      id,
      caseId,
      ...docInput,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'firms', firmId, 'cases', caseId, 'documents', id), data);
    await addTimelineEvent(firmId, caseId, {
      eventType: 'document_uploaded',
      summary: `إرفاق مستند: ${docInput.title} (${docInput.fileName})`,
      actorUid: docInput.uploadedByUid,
      actorName: docInput.uploadedByName,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Legal Drafts & Versions ---
export async function listDrafts(firmId: string): Promise<LegalDraft[]> {
  const path = `firms/${firmId}/drafts`;
  try {
    const snap = await getDocs(
      query(collection(db, 'firms', firmId, 'drafts'), orderBy('updatedAt', 'desc'), limit(50))
    );
    return snap.docs.map((d) => d.data() as LegalDraft);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveLegalDraft(
  firmId: string,
  draftInput: {
    id?: string;
    caseId?: string;
    clientId?: string;
    docType: string;
    title: string;
    content: string;
    citations?: string[];
    version: number;
    changeId?: string;
    createdByUid: string;
  },
  actorName: string,
  changeNote?: string
): Promise<LegalDraft> {
  const isNew = !draftInput.id;
  const id = draftInput.id || makeId('drf');
  const path = `firms/${firmId}/drafts/${id}`;
  try {
    const citations = (draftInput.citations || []).slice(0, 20);
    if (isNew) {
      const data: LegalDraft = {
        id,
        ...(draftInput.caseId ? { caseId: draftInput.caseId } : {}),
        ...(draftInput.clientId ? { clientId: draftInput.clientId } : {}),
        docType: draftInput.docType,
        title: draftInput.title,
        content: draftInput.content,
        citations,
        status: 'draft',
        version: 1,
        ...(draftInput.changeId ? { changeId: draftInput.changeId } : {}),
        createdByUid: draftInput.createdByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const verId = makeId('ver');
      const batch = writeBatch(db);
      batch.set(doc(db, 'firms', firmId, 'drafts', id), data);
      batch.set(doc(db, 'firms', firmId, 'drafts', id, 'versions', verId), {
        id: verId,
        version: 1,
        content: draftInput.content,
        changeNote: changeNote || 'إنشاء المسودة الأولية',
        savedByUid: draftInput.createdByUid,
        savedByName: actorName,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return data;
    } else {
      const nextVersion = draftInput.version + 1;
      const verId = makeId('ver');
      const batch = writeBatch(db);
      batch.update(doc(db, 'firms', firmId, 'drafts', id), {
        caseId: draftInput.caseId ?? '',
        clientId: draftInput.clientId ?? '',
        docType: draftInput.docType,
        title: draftInput.title,
        content: draftInput.content,
        citations,
        version: nextVersion,
        changeId: draftInput.changeId ?? makeId('chg'),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'firms', firmId, 'drafts', id, 'versions', verId), {
        id: verId,
        version: nextVersion,
        content: draftInput.content,
        changeNote: changeNote || `حفظ الإصدار ${nextVersion}`,
        savedByUid: draftInput.createdByUid,
        savedByName: actorName,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        ...draftInput,
        id,
        status: 'draft',
        version: nextVersion,
        citations,
      } as LegalDraft;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function approveLegalDraft(
  firmId: string,
  draftId: string,
  lawyerUid: string,
  lawyerEmail: string
): Promise<void> {
  const path = `firms/${firmId}/drafts/${draftId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'drafts', draftId), {
      status: 'approved',
      approvedByUid: lawyerUid,
      updatedAt: serverTimestamp(),
    });
    await logAudit(firmId, {
      action: 'DRAFT_APPROVED',
      resourceType: 'draft',
      resourceId: draftId,
      actorUid: lawyerUid,
      actorEmail: lawyerEmail,
      details: 'اعتماد المحرر القانوني من المحامي',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function reopenApprovedDraft(
  firmId: string,
  draftId: string,
  currentVersion: number,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}/drafts/${draftId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'drafts', draftId), {
      status: 'draft',
      version: currentVersion + 1,
      changeId: makeId('chg'),
      updatedAt: serverTimestamp(),
    });
    await logAudit(firmId, {
      action: 'DRAFT_REOPENED',
      resourceType: 'draft',
      resourceId: draftId,
      actorUid,
      actorEmail,
      details: `إعادة فتح المحرر المعتمد للتعديل (الإصدار ${currentVersion + 1})`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listDraftVersions(firmId: string, draftId: string): Promise<DraftVersion[]> {
  const path = `firms/${firmId}/drafts/${draftId}/versions`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('version', 'desc'), limit(20))
    );
    return snap.docs.map((d) => d.data() as DraftVersion);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// --- Custom Verified Laws ---
export async function listCustomLaws(firmId: string): Promise<YemeniLegislation[]> {
  const path = `firms/${firmId}/customLaws`;
  try {
    const snap = await getDocs(query(collection(db, path), orderBy('createdAt', 'desc'), limit(40)));
    return snap.docs.map((d) => {
      const raw = d.data() as {
        id: string;
        title: string;
        lawNumber?: string;
        year: number;
        legislationType: YemeniLegislation['legislationType'];
        source: string;
        publishedDate?: string;
        effectiveDate?: string;
        verificationStatus: 'verified' | 'needs_review';
        articlesText: string;
        fileName?: string;
        fileMimeType?: string;
        fileBase64?: string;
        fileSize?: number;
      };
      return {
        id: raw.id,
        title: raw.title,
        lawNumber: raw.lawNumber || 'مخصص',
        year: raw.year,
        legislationType: raw.legislationType,
        source: raw.source,
        publishedDate: raw.publishedDate || String(raw.year),
        effectiveDate: raw.effectiveDate,
        verificationStatus: raw.verificationStatus,
        versionDate: raw.publishedDate || String(raw.year),
        fileName: raw.fileName,
        fileMimeType: raw.fileMimeType,
        fileBase64: raw.fileBase64,
        fileSize: raw.fileSize,
        articles: raw.articlesText
          .split(/\n(?=مادة\s*\()/g)
          .map((chunk, i) => {
            const match = chunk.match(/مادة\s*\((\d+)\)\s*:?\s*([\s\S]*)/);
            return {
              articleNumber: match ? match[1] : String(i + 1),
              text: match ? match[2].trim() : chunk.trim(),
            };
          })
          .filter((a) => a.text.length > 0),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addCustomLaw(
  firmId: string,
  law: {
    title: string;
    lawNumber?: string;
    year: number;
    legislationType: YemeniLegislation['legislationType'];
    source: string;
    publishedDate?: string;
    effectiveDate?: string;
    verificationStatus: 'verified' | 'needs_review';
    articlesText: string;
    createdByUid: string;
    fileName?: string;
    fileMimeType?: string;
    fileBase64?: string;
    fileSize?: number;
  }
): Promise<void> {
  const id = makeId('law');
  const path = `firms/${firmId}/customLaws/${id}`;
  try {
    await setDoc(doc(db, 'firms', firmId, 'customLaws', id), {
      id,
      ...law,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// --- Agent Logs & Audit Logs ---
export async function logAgentExecution(
  firmId: string,
  entry: Omit<AgentLog, 'id' | 'createdAt'>
): Promise<void> {
  const id = makeId('ag');
  const path = `firms/${firmId}/agentLogs/${id}`;
  try {
    await setDoc(doc(db, 'firms', firmId, 'agentLogs', id), {
      id,
      ...entry,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listAgentLogs(firmId: string): Promise<AgentLog[]> {
  const path = `firms/${firmId}/agentLogs`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(30))
    );
    return snap.docs.map((d) => d.data() as AgentLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function logAudit(
  firmId: string,
  entry: Omit<AuditLog, 'id' | 'createdAt'>
): Promise<void> {
  const id = makeId('aud');
  const path = `firms/${firmId}/auditLogs/${id}`;
  try {
    await setDoc(doc(db, 'firms', firmId, 'auditLogs', id), {
      id,
      ...entry,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listAuditLogs(firmId: string): Promise<AuditLog[]> {
  const path = `firms/${firmId}/auditLogs`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(40))
    );
    return snap.docs.map((d) => d.data() as AuditLog);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteFirmClient(firmId: string, clientId: string): Promise<void> {
  const path = `firms/${firmId}/clients/${clientId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'clients', clientId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Billing & Invoices ---
export async function listInvoices(firmId: string): Promise<LegalInvoice[]> {
  const path = `firms/${firmId}/invoices`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(100))
    );
    return snap.docs.map((d) => d.data() as LegalInvoice);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createInvoice(
  firmId: string,
  invoice: Omit<LegalInvoice, 'id' | 'createdAt' | 'updatedAt'>,
  actorEmail: string
): Promise<LegalInvoice> {
  const id = makeId('inv');
  const path = `firms/${firmId}/invoices/${id}`;
  try {
    const data: LegalInvoice = {
      ...invoice,
      id,
      ...(invoice.caseId ? { caseId: invoice.caseId } : {}),
      ...(invoice.caseTitle ? { caseTitle: invoice.caseTitle } : {}),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'firms', firmId, 'invoices', id), data);
    await logAudit(firmId, {
      action: 'INVOICE_CREATED',
      resourceType: 'invoice',
      resourceId: id,
      actorUid: invoice.createdByUid,
      actorEmail,
      details: `إصدار فاتورة أتعاب رقم ${invoice.invoiceNumber} للموكل ${invoice.clientName} بمبلغ ${invoice.amount} ${invoice.currency}`,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateInvoicePayment(
  firmId: string,
  invoiceId: string,
  paidAmount: number,
  status: InvoiceStatus,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}/invoices/${invoiceId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'invoices', invoiceId), {
      paidAmount,
      status,
      updatedAt: serverTimestamp(),
    });
    await logAudit(firmId, {
      action: 'INVOICE_UPDATED',
      resourceType: 'invoice',
      resourceId: invoiceId,
      actorUid,
      actorEmail,
      details: `تحديث سداد الفاتورة (${invoiceId}) إلى ${paidAmount} — الحالة: ${status}`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

// --- Legal Calendar, Appointments & Legal Diary ---
export async function listAppointments(firmId: string): Promise<LegalAppointment[]> {
  const path = `firms/${firmId}/appointments`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('date', 'asc'), limit(200))
    );
    return snap.docs.map((d) => d.data() as LegalAppointment);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAppointment(
  firmId: string,
  appointment: Omit<LegalAppointment, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<LegalAppointment> {
  const isNew = !appointment.id;
  const id = appointment.id || makeId('apt');
  const path = `firms/${firmId}/appointments/${id}`;
  try {
    if (isNew) {
      const data: LegalAppointment = {
        id,
        title: appointment.title.trim(),
        appointmentType: appointment.appointmentType,
        date: appointment.date,
        ...(appointment.startTime ? { startTime: appointment.startTime } : {}),
        ...(appointment.endTime ? { endTime: appointment.endTime } : {}),
        ...(appointment.location ? { location: appointment.location.trim() } : {}),
        ...(appointment.notes ? { notes: appointment.notes.trim() } : {}),
        ...(appointment.legalBasis ? { legalBasis: appointment.legalBasis.trim() } : {}),
        ...(appointment.caseId ? { caseId: appointment.caseId } : {}),
        ...(appointment.caseNumber ? { caseNumber: appointment.caseNumber } : {}),
        ...(appointment.caseTitle ? { caseTitle: appointment.caseTitle } : {}),
        ...(appointment.clientId ? { clientId: appointment.clientId } : {}),
        ...(appointment.clientName ? { clientName: appointment.clientName } : {}),
        assignedToUid: appointment.assignedToUid,
        assignedToName: appointment.assignedToName,
        isPersonal: appointment.isPersonal,
        reminderMinutes: appointment.reminderMinutes,
        status: appointment.status,
        ...(appointment.googleCalendarEventId
          ? { googleCalendarEventId: appointment.googleCalendarEventId }
          : {}),
        createdByUid: appointment.createdByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'appointments', id), data);
      await logAudit(firmId, {
        action: 'APPOINTMENT_CREATED',
        resourceType: 'appointment',
        resourceId: id,
        actorUid: appointment.createdByUid,
        actorEmail,
        details: `جدولة موعد قانوني: ${data.title} (${data.date})`,
      });
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'appointments', id), {
        title: appointment.title.trim(),
        appointmentType: appointment.appointmentType,
        date: appointment.date,
        startTime: appointment.startTime ?? '',
        endTime: appointment.endTime ?? '',
        location: appointment.location ? appointment.location.trim() : '',
        notes: appointment.notes ? appointment.notes.trim() : '',
        legalBasis: appointment.legalBasis ? appointment.legalBasis.trim() : '',
        caseId: appointment.caseId ?? '',
        caseNumber: appointment.caseNumber ?? '',
        caseTitle: appointment.caseTitle ?? '',
        clientId: appointment.clientId ?? '',
        clientName: appointment.clientName ?? '',
        assignedToUid: appointment.assignedToUid,
        assignedToName: appointment.assignedToName,
        isPersonal: appointment.isPersonal,
        reminderMinutes: appointment.reminderMinutes,
        status: appointment.status,
        googleCalendarEventId: appointment.googleCalendarEventId ?? '',
        updatedAt: serverTimestamp(),
      });
      return { ...appointment, id } as LegalAppointment;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateAppointmentStatus(
  firmId: string,
  appointmentId: string,
  status: LegalAppointment['status']
): Promise<void> {
  const path = `firms/${firmId}/appointments/${appointmentId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'appointments', appointmentId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function linkAppointmentGoogleEvent(
  firmId: string,
  appointmentId: string,
  googleCalendarEventId: string
): Promise<void> {
  const path = `firms/${firmId}/appointments/${appointmentId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'appointments', appointmentId), {
      googleCalendarEventId,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAppointment(firmId: string, appointmentId: string): Promise<void> {
  const path = `firms/${firmId}/appointments/${appointmentId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'appointments', appointmentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export interface FirmCaseScheduleBundle {
  hearings: Array<CaseHearing & { caseNumber: string; caseTitle: string; clientName: string }>;
  tasks: Array<CaseTask & { caseNumber: string; caseTitle: string; clientName: string }>;
}

export async function loadFirmCaseSchedules(
  firmId: string,
  cases: LegalCase[]
): Promise<FirmCaseScheduleBundle> {
  const activeSlice = cases.slice(0, 30);
  const results = await Promise.all(
    activeSlice.map(async (c) => {
      const base = `firms/${firmId}/cases/${c.id}`;
      const [hSnap, tSnap] = await Promise.all([
        getDocs(query(collection(db, base, 'hearings'), orderBy('hearingDate', 'asc'), limit(30))),
        getDocs(query(collection(db, base, 'tasks'), orderBy('createdAt', 'desc'), limit(30))),
      ]);
      return {
        caseMeta: c,
        hearings: hSnap.docs.map((d) => d.data() as CaseHearing),
        tasks: tSnap.docs.map((d) => d.data() as CaseTask),
      };
    })
  );

  const hearings: FirmCaseScheduleBundle['hearings'] = [];
  const tasks: FirmCaseScheduleBundle['tasks'] = [];
  for (const row of results) {
    for (const h of row.hearings) {
      hearings.push({
        ...h,
        caseNumber: row.caseMeta.caseNumber,
        caseTitle: row.caseMeta.title,
        clientName: row.caseMeta.clientName,
      });
    }
    for (const t of row.tasks) {
      if (t.dueDate) {
        tasks.push({
          ...t,
          caseNumber: row.caseMeta.caseNumber,
          caseTitle: row.caseMeta.title,
          clientName: row.caseMeta.clientName,
        });
      }
    }
  }
  return { hearings, tasks };
}

// --- Custom AI Agent Trainings ---
export async function listAgentTrainings(firmId: string): Promise<AgentTrainingEntry[]> {
  const path = `firms/${firmId}/agentTrainings`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(60))
    );
    return snap.docs.map((d) => d.data() as AgentTrainingEntry);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveAgentTraining(
  firmId: string,
  training: Omit<AgentTrainingEntry, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<AgentTrainingEntry> {
  const isNew = !training.id;
  const id = training.id || makeId('trn');
  const path = `firms/${firmId}/agentTrainings/${id}`;
  const cleanTitle = training.title.trim().slice(0, 200);
  const cleanPrompt = training.promptInstruction.trim().slice(0, 8000);
  const cleanKnowledge = training.extractedKnowledge.trim().slice(0, 30000);

  try {
    if (isNew) {
      const data: AgentTrainingEntry = {
        id,
        targetAgentId: training.targetAgentId,
        title: cleanTitle,
        sourceType: training.sourceType,
        ...(training.fileName ? { fileName: training.fileName.slice(0, 250) } : {}),
        ...(training.mimeType ? { mimeType: training.mimeType.slice(0, 150) } : {}),
        promptInstruction: cleanPrompt,
        extractedKnowledge: cleanKnowledge,
        isActive: training.isActive,
        createdByUid: training.createdByUid,
        createdByName: training.createdByName.slice(0, 150),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'agentTrainings', id), data);
      await logAudit(firmId, {
        action: 'AGENT_TRAINING_CREATED',
        resourceType: 'agentTraining',
        resourceId: id,
        actorUid: training.createdByUid,
        actorEmail,
        details: `إضافة مادة تدريب للوكيل (${training.targetAgentId}): ${cleanTitle}`,
      });
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'agentTrainings', id), {
        targetAgentId: training.targetAgentId,
        title: cleanTitle,
        promptInstruction: cleanPrompt,
        extractedKnowledge: cleanKnowledge,
        isActive: training.isActive,
        updatedAt: serverTimestamp(),
      });
      return {
        ...training,
        id,
        title: cleanTitle,
        promptInstruction: cleanPrompt,
        extractedKnowledge: cleanKnowledge,
      } as AgentTrainingEntry;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function toggleAgentTrainingActive(
  firmId: string,
  trainingId: string,
  isActive: boolean
): Promise<void> {
  const path = `firms/${firmId}/agentTrainings/${trainingId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'agentTrainings', trainingId), {
      isActive,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteAgentTraining(firmId: string, trainingId: string): Promise<void> {
  const path = `firms/${firmId}/agentTrainings/${trainingId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'agentTrainings', trainingId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
