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
import {
  detectAttachmentType,
  joinBase64Chunks,
  splitBase64IntoChunks,
} from '../lib/caseAttachments.ts';
import {
  APPOINTMENT_TYPE_LABELS_AR,
  CASE_STATUS_LABELS_AR,
  type AgentLog,
  type AgentTrainingEntry,
  type AuditLog,
  type CaseDocument,
  type CaseDocumentAttachmentType,
  type CaseDocumentChunk,
  type CaseHearing,
  type CaseStatus,
  type CaseTask,
  type ClientPortalLink,
  type ClientRecord,
  type CustomClause,
  type DeviceSession,
  type DraftVersion,
  type FeeAgreement,
  type FeePayment,
  type Firm,
  type FirmInvite,
  type FirmMember,
  type FirmRole,
  type FirmWorkRule,
  type FirmWorkScheduleItem,
  type LegalAppointment,
  type LegalCase,
  type LegalConsultation,
  type LegalDraft,
  type PowerOfAttorney,
  type PublicClientPortalRecord,
  type TimelineEvent,
  type TraineeMessage,
  type TraineeWorkItem,
  type TraineeWorkStatus,
  type UserProfile,
  type WorkScheduleStatus,
  type YemeniLegislation,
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

export async function updateFirmProfileAndLetterhead(
  firmId: string,
  updates: Partial<
    Pick<
      Firm,
      | 'name'
      | 'licenseNumber'
      | 'city'
      | 'address'
      | 'phone'
      | 'letterheadSubtitle'
      | 'letterheadFooterNote'
      | 'letterheadStampText'
      | 'letterheadLogoBase64'
    >
  >,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.name === 'string') payload.name = updates.name.trim().slice(0, 200);
    if (typeof updates.licenseNumber === 'string') payload.licenseNumber = updates.licenseNumber.trim().slice(0, 80);
    if (typeof updates.city === 'string') payload.city = updates.city.trim().slice(0, 80);
    if (typeof updates.address === 'string') payload.address = updates.address.trim().slice(0, 300);
    if (typeof updates.phone === 'string') payload.phone = updates.phone.trim().slice(0, 40);
    if (typeof updates.letterheadSubtitle === 'string') {
      payload.letterheadSubtitle = updates.letterheadSubtitle.trim().slice(0, 250);
    }
    if (typeof updates.letterheadFooterNote === 'string') {
      payload.letterheadFooterNote = updates.letterheadFooterNote.trim().slice(0, 350);
    }
    if (typeof updates.letterheadStampText === 'string') {
      payload.letterheadStampText = updates.letterheadStampText.trim().slice(0, 180);
    }
    if (typeof updates.letterheadLogoBase64 === 'string') {
      payload.letterheadLogoBase64 = updates.letterheadLogoBase64.trim().slice(0, 250_000);
    }

    await updateDoc(doc(db, 'firms', firmId), payload);
    await logAudit(firmId, {
      action: 'FIRM_PROFILE_UPDATED',
      resourceType: 'firm',
      resourceId: firmId,
      actorUid,
      actorEmail,
      details: 'تحديث بيانات المكتب وإعدادات الترويسة والشعار السحابية',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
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

export async function listAppOwnerAccessibleFirms(): Promise<Firm[]> {
  const path = 'firms';
  try {
    const snap = await getDocs(query(collection(db, 'firms'), limit(20)));
    return snap.docs.map((d) => d.data() as Firm);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function ensureCoOwnerMembership(params: {
  firmId: string;
  uid: string;
  email: string;
  displayName: string;
}): Promise<FirmMember> {
  const normalizedEmail = params.email.trim().toLowerCase();
  const memberPath = `firms/${params.firmId}/members/${params.uid}`;
  try {
    const memberRef = doc(db, 'firms', params.firmId, 'members', params.uid);
    const snap = await getDoc(memberRef);
    if (snap.exists()) {
      const existing = snap.data() as FirmMember;
      if (existing.role === 'owner' && existing.status === 'active') {
        return existing;
      }
      if (existing.status === 'active' && existing.role !== 'owner') {
        await updateDoc(memberRef, {
          role: 'owner',
          status: 'active',
          displayName: existing.displayName || params.displayName,
          updatedAt: serverTimestamp(),
        });
        await logAudit(params.firmId, {
          action: 'CO_OWNER_PROMOTED',
          resourceType: 'member',
          resourceId: params.uid,
          actorUid: params.uid,
          actorEmail: normalizedEmail,
          details: `ترقية المالك المعتمد للتطبيق (${normalizedEmail}) إلى دور مالك مشارك`,
        });
        return { ...existing, role: 'owner', status: 'active' };
      }
      return existing;
    }

    const batch = writeBatch(db);
    const memberDoc: FirmMember = {
      uid: params.uid,
      email: normalizedEmail,
      displayName: params.displayName || normalizedEmail.split('@')[0],
      role: 'owner',
      status: 'active',
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    batch.set(memberRef, memberDoc);
    batch.update(doc(db, 'users', params.uid), {
      activeFirmId: params.firmId,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    await logAudit(params.firmId, {
      action: 'CO_OWNER_JOINED',
      resourceType: 'member',
      resourceId: params.uid,
      actorUid: params.uid,
      actorEmail: normalizedEmail,
      details: `انضمام المالك المشارك المعتمد للتطبيق (${normalizedEmail}) بصلاحيات المالك`,
    });
    return memberDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, memberPath);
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
  role: FirmRole;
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
  role: FirmRole;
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
  actorEmail: string,
  previousStatus?: CaseStatus
): Promise<LegalCase> {
  const isNew = !legalCase.id;
  const id = legalCase.id || makeId('case');
  const path = `firms/${firmId}/cases/${id}`;
  const cleanFollowUpMode = legalCase.followUpMode === 'trainee' ? 'trainee' : 'lawyer';
  const cleanJudgeName = (legalCase.judgeName ?? '').trim().slice(0, 150);
  const cleanFollowUpByUid = (legalCase.followUpByUid ?? '').trim().slice(0, 128);
  const cleanFollowUpByName = (legalCase.followUpByName ?? legalCase.leadLawyerName).trim().slice(0, 150);
  const cleanRequiredAction = (legalCase.requiredLawyerAction ?? '').trim().slice(0, 500);
  const cleanNextHearingDate = (legalCase.nextHearingDate ?? '').trim().slice(0, 40);
  const cleanParties = (legalCase.parties || []).map((p) => p.trim()).filter(Boolean).slice(0, 10);
  const cleanTags = (legalCase.tags || []).map((t) => t.trim()).filter(Boolean).slice(0, 10);

  try {
    if (isNew) {
      const docData: LegalCase = {
        ...legalCase,
        id,
        circuit: (legalCase.circuit ?? '').trim().slice(0, 150),
        judgeName: cleanJudgeName,
        parties: cleanParties,
        tags: cleanTags,
        followUpMode: cleanFollowUpMode,
        followUpByUid: cleanFollowUpByUid,
        followUpByName: cleanFollowUpByName,
        requiredLawyerAction: cleanRequiredAction,
        nextHearingDate: cleanNextHearingDate,
        factsSummary: (legalCase.factsSummary ?? '').trim().slice(0, 20000),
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
        circuit: (legalCase.circuit ?? '').trim().slice(0, 150),
        judgeName: cleanJudgeName,
        parties: cleanParties,
        tags: cleanTags,
        clientId: legalCase.clientId,
        clientName: legalCase.clientName,
        leadLawyerUid: legalCase.leadLawyerUid,
        leadLawyerName: legalCase.leadLawyerName,
        followUpMode: cleanFollowUpMode,
        followUpByUid: cleanFollowUpByUid,
        followUpByName: cleanFollowUpByName,
        requiredLawyerAction: cleanRequiredAction,
        nextHearingDate: cleanNextHearingDate,
        registrationDate: legalCase.registrationDate,
        status: legalCase.status,
        factsSummary: (legalCase.factsSummary ?? '').trim().slice(0, 20000),
        updatedAt: serverTimestamp(),
      });
      await addTimelineEvent(firmId, id, {
        eventType: 'case_updated',
        summary: `تحديث بيانات القضية (${CASE_STATUS_LABELS_AR[legalCase.status]})`,
        actorUid: legalCase.createdByUid,
        actorName,
      });
      if (previousStatus && previousStatus !== legalCase.status) {
        await addTimelineEvent(firmId, id, {
          eventType: 'status_changed',
          summary: `تغيير حالة القضية من «${CASE_STATUS_LABELS_AR[previousStatus]}» إلى «${CASE_STATUS_LABELS_AR[legalCase.status]}»`,
          actorUid: legalCase.createdByUid,
          actorName,
        });
      }
      return {
        ...legalCase,
        id,
        judgeName: cleanJudgeName,
        parties: cleanParties,
        followUpMode: cleanFollowUpMode,
        followUpByUid: cleanFollowUpByUid,
        followUpByName: cleanFollowUpByName,
        requiredLawyerAction: cleanRequiredAction,
        nextHearingDate: cleanNextHearingDate,
      } as LegalCase;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateCaseTracking(
  firmId: string,
  caseId: string,
  updates: {
    followUpMode: 'lawyer' | 'trainee';
    followUpByUid?: string;
    followUpByName: string;
    judgeName?: string;
    requiredLawyerAction?: string;
    nextHearingDate?: string;
    parties?: string[];
    status?: CaseStatus;
  },
  actorUid: string,
  actorName: string,
  previousStatus?: CaseStatus
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}`;
  try {
    const payload: Record<string, unknown> = {
      followUpMode: updates.followUpMode === 'trainee' ? 'trainee' : 'lawyer',
      followUpByUid: (updates.followUpByUid ?? '').trim().slice(0, 128),
      followUpByName: updates.followUpByName.trim().slice(0, 150),
      judgeName: (updates.judgeName ?? '').trim().slice(0, 150),
      requiredLawyerAction: (updates.requiredLawyerAction ?? '').trim().slice(0, 500),
      nextHearingDate: (updates.nextHearingDate ?? '').trim().slice(0, 40),
      updatedAt: serverTimestamp(),
    };
    if (updates.parties !== undefined) {
      payload.parties = updates.parties.map((p) => p.trim()).filter(Boolean).slice(0, 10);
    }
    if (updates.status !== undefined) {
      payload.status = updates.status;
    }
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId), payload);
    await addTimelineEvent(firmId, caseId, {
      eventType: 'tracking_updated',
      summary: `تحديث متابعة القضية (${
        updates.followUpMode === 'trainee' ? 'متدرب' : 'المحامي'
      }: ${updates.followUpByName.trim() || '—'}${
        updates.requiredLawyerAction?.trim()
          ? ` · الإجراء: ${updates.requiredLawyerAction.trim().slice(0, 80)}`
          : ''
      })`,
      actorUid,
      actorName,
    });
    if (updates.status && previousStatus && updates.status !== previousStatus) {
      await addTimelineEvent(firmId, caseId, {
        eventType: 'status_changed',
        summary: `تغيير حالة القضية من «${CASE_STATUS_LABELS_AR[previousStatus]}» إلى «${CASE_STATUS_LABELS_AR[updates.status]}»`,
        actorUid,
        actorName,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateCaseStatus(
  firmId: string,
  caseId: string,
  status: CaseStatus,
  actorUid: string,
  actorName: string,
  previousStatus?: CaseStatus
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId), {
      status,
      updatedAt: serverTimestamp(),
    });
    const nextLabel = CASE_STATUS_LABELS_AR[status] || status;
    const summary =
      previousStatus && previousStatus !== status
        ? `تغيير حالة القضية من «${CASE_STATUS_LABELS_AR[previousStatus] || previousStatus}» إلى «${nextLabel}»`
        : `تغيير حالة القضية إلى: ${nextLabel}`;
    await addTimelineEvent(firmId, caseId, {
      eventType: 'status_changed',
      summary,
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
  status: CaseHearing['status'],
  hearingDate?: string,
  actorUid?: string,
  actorName?: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/hearings/${hearingId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'hearings', hearingId), {
      status,
    });
    if (actorUid && actorName) {
      const statusAr =
        status === 'scheduled' ? 'مجدولة' : status === 'completed' ? 'منعقدة' : 'مؤجلة';
      await addTimelineEvent(firmId, caseId, {
        eventType: 'hearing_status_changed',
        summary: `تغيير حالة الجلسة${hearingDate ? ` (${hearingDate})` : ''} إلى: ${statusAr}`,
        actorUid,
        actorName,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateCaseHearing(
  firmId: string,
  caseId: string,
  hearingId: string,
  updates: {
    hearingDate: string;
    court?: string;
    circuit?: string;
    notes?: string;
    nextAction?: string;
    status: CaseHearing['status'];
  },
  actorUid: string,
  actorName: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/hearings/${hearingId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'hearings', hearingId), {
      hearingDate: updates.hearingDate.trim().slice(0, 40),
      court: (updates.court ?? '').trim().slice(0, 150),
      circuit: (updates.circuit ?? '').trim().slice(0, 150),
      notes: (updates.notes ?? '').trim().slice(0, 4000),
      nextAction: (updates.nextAction ?? '').trim().slice(0, 500),
      status: updates.status,
    });
    await addTimelineEvent(firmId, caseId, {
      eventType: 'hearing_updated',
      summary: `تعديل حركة الجلسة (${updates.hearingDate}) — الحالة: ${
        updates.status === 'scheduled'
          ? 'مجدولة'
          : updates.status === 'completed'
          ? 'منعقدة'
          : 'مؤجلة'
      }`,
      actorUid,
      actorName,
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

export async function updateCaseTask(
  firmId: string,
  caseId: string,
  taskId: string,
  updates: {
    title: string;
    assigneeName?: string;
    dueDate?: string;
    priority: CaseTask['priority'];
    status: CaseTask['status'];
  },
  actorUid: string,
  actorName: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'tasks', taskId), {
      title: updates.title.trim().slice(0, 250),
      assigneeName: (updates.assigneeName ?? '').trim().slice(0, 150),
      dueDate: (updates.dueDate ?? '').trim().slice(0, 40),
      priority: updates.priority,
      status: updates.status,
      updatedAt: serverTimestamp(),
    });
    await addTimelineEvent(firmId, caseId, {
      eventType: 'task_updated',
      summary: `تعديل المهمة: ${updates.title.trim().slice(0, 120)}`,
      actorUid,
      actorName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function toggleCaseTaskStatus(
  firmId: string,
  caseId: string,
  taskId: string,
  status: CaseTask['status'],
  taskTitle?: string,
  actorUid?: string,
  actorName?: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/tasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'tasks', taskId), {
      status,
      updatedAt: serverTimestamp(),
    });
    if (actorUid && actorName) {
      const taskStatusAr =
        status === 'completed'
          ? 'مكتملة'
          : status === 'in_progress'
          ? 'قيد التنفيذ'
          : 'قيد الانتظار';
      await addTimelineEvent(firmId, caseId, {
        eventType: 'task_status_changed',
        summary: `تحديث حالة المهمة${taskTitle ? ` (${taskTitle.slice(0, 80)})` : ''} إلى: ${taskStatusAr}`,
        actorUid,
        actorName,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function addCaseDocument(
  firmId: string,
  caseId: string,
  docInput: Omit<CaseDocument, 'id' | 'caseId' | 'createdAt'> & {
    fileBase64?: string;
  }
): Promise<CaseDocument> {
  const id = makeId('doc');
  const path = `firms/${firmId}/cases/${caseId}/documents/${id}`;
  try {
    const { fileBase64, ...docFields } = docInput;
    const attachmentType =
      docFields.attachmentType ??
      detectAttachmentType(docFields.fileName, docFields.mimeType);

    const chunks = fileBase64 ? splitBase64IntoChunks(fileBase64) : [];
    const hasStoredFile = chunks.length > 0;
    const cleanFileSize =
      typeof docFields.fileSizeBytes === 'number' && Number.isFinite(docFields.fileSizeBytes)
        ? Math.max(0, Math.min(10_485_760, Math.round(docFields.fileSizeBytes)))
        : undefined;

    const data: CaseDocument = {
      id,
      caseId,
      title: docFields.title.trim().slice(0, 250),
      category: docFields.category.trim().slice(0, 80) || 'مراسلات ومستندات أخرى',
      fileName: docFields.fileName.trim().slice(0, 250) || 'document.txt',
      mimeType: (docFields.mimeType ?? 'text/plain').trim().slice(0, 120),
      extractedText: (docFields.extractedText ?? '').trim().slice(0, 50000),
      attachmentType,
      ...(cleanFileSize !== undefined ? { fileSizeBytes: cleanFileSize } : {}),
      hasStoredFile,
      chunkCount: chunks.length,
      uploadedByUid: docFields.uploadedByUid,
      uploadedByName: docFields.uploadedByName,
      createdAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'firms', firmId, 'cases', caseId, 'documents', id), data);
    chunks.forEach((chunkData, index) => {
      const chunkId = `chunk_${index}`;
      batch.set(doc(db, 'firms', firmId, 'cases', caseId, 'documents', id, 'chunks', chunkId), {
        id: chunkId,
        docId: id,
        index,
        data: chunkData,
        createdByUid: docFields.uploadedByUid,
        createdAt: serverTimestamp(),
      });
    });
    await batch.commit();

    await addTimelineEvent(firmId, caseId, {
      eventType: 'document_uploaded',
      summary: `إرفاق ${hasStoredFile ? 'ملف مكمل' : 'مستند'}: ${data.title} (${data.fileName})`,
      actorUid: docFields.uploadedByUid,
      actorName: docFields.uploadedByName,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function loadCaseDocumentFile(
  firmId: string,
  caseId: string,
  docId: string
): Promise<string> {
  const path = `firms/${firmId}/cases/${caseId}/documents/${docId}/chunks`;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'firms', firmId, 'cases', caseId, 'documents', docId, 'chunks'),
        orderBy('index', 'asc'),
        limit(25)
      )
    );
    if (snap.empty) {
      throw new Error('لم يتم العثور على نسخة الملف المرفقة لهذا المستند.');
    }
    const chunks = snap.docs.map((d) => d.data() as CaseDocumentChunk);
    return joinBase64Chunks(chunks);
  } catch (err) {
    if (err instanceof Error && err.message.includes('لم يتم العثور')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateCaseDocument(
  firmId: string,
  caseId: string,
  docId: string,
  updates: {
    title: string;
    category: string;
    fileName: string;
    mimeType?: string;
    extractedText?: string;
    fileBase64?: string;
    fileSizeBytes?: number;
    attachmentType?: CaseDocumentAttachmentType;
  },
  actorUid: string,
  actorName: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/documents/${docId}`;
  try {
    const attachmentType =
      updates.attachmentType ?? detectAttachmentType(updates.fileName, updates.mimeType);

    const updatePayload: Record<string, unknown> = {
      title: updates.title.trim().slice(0, 250),
      category: updates.category.trim().slice(0, 80) || 'مستند',
      fileName: updates.fileName.trim().slice(0, 250) || 'document.txt',
      mimeType: (updates.mimeType ?? 'text/plain').trim().slice(0, 120),
      extractedText: (updates.extractedText ?? '').trim().slice(0, 50000),
      attachmentType,
    };

    if (updates.fileBase64) {
      const newChunks = splitBase64IntoChunks(updates.fileBase64);
      const oldChunksSnap = await getDocs(
        collection(db, 'firms', firmId, 'cases', caseId, 'documents', docId, 'chunks')
      );
      const batch = writeBatch(db);
      oldChunksSnap.docs.forEach((oldDoc) => {
        batch.delete(oldDoc.ref);
      });
      newChunks.forEach((chunkData, index) => {
        const chunkId = `chunk_${index}`;
        batch.set(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId, 'chunks', chunkId), {
          id: chunkId,
          docId,
          index,
          data: chunkData,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        });
      });
      updatePayload.hasStoredFile = newChunks.length > 0;
      updatePayload.chunkCount = newChunks.length;
      if (typeof updates.fileSizeBytes === 'number' && Number.isFinite(updates.fileSizeBytes)) {
        updatePayload.fileSizeBytes = Math.max(0, Math.min(10_485_760, Math.round(updates.fileSizeBytes)));
      }
      batch.update(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId), updatePayload);
      await batch.commit();
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId), updatePayload);
    }

    await addTimelineEvent(firmId, caseId, {
      eventType: 'document_updated',
      summary: `تعديل ملف/مستند القضية: ${updates.title.trim().slice(0, 120)} (${updates.fileName.trim()})`,
      actorUid,
      actorName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCaseDocument(
  firmId: string,
  caseId: string,
  docId: string,
  docTitle: string,
  actorUid: string,
  actorName: string
): Promise<void> {
  const path = `firms/${firmId}/cases/${caseId}/documents/${docId}`;
  try {
    const chunksSnap = await getDocs(
      collection(db, 'firms', firmId, 'cases', caseId, 'documents', docId, 'chunks')
    );
    if (!chunksSnap.empty) {
      const batch = writeBatch(db);
      chunksSnap.docs.forEach((chunkDoc) => {
        batch.delete(chunkDoc.ref);
      });
      batch.delete(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId));
      await batch.commit();
    } else {
      await deleteDoc(doc(db, 'firms', firmId, 'cases', caseId, 'documents', docId));
    }
    await addTimelineEvent(firmId, caseId, {
      eventType: 'document_deleted',
      summary: `حذف مستند من القضية: ${docTitle}`,
      actorUid,
      actorName,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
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
function formatFirestoreDateIso(ts: unknown): string | undefined {
  if (!ts) return undefined;
  if (typeof ts === 'string') {
    const trimmed = ts.trim();
    return /^\d{4}-\d{2}-\d{2}/.test(trimmed) ? trimmed.slice(0, 10) : undefined;
  }
  if (typeof ts === 'object') {
    const rec = ts as { toDate?: () => Date; seconds?: number };
    if (typeof rec.toDate === 'function') {
      return rec.toDate().toISOString().slice(0, 10);
    }
    if (typeof rec.seconds === 'number') {
      return new Date(rec.seconds * 1000).toISOString().slice(0, 10);
    }
  }
  return undefined;
}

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
        createdAt?: unknown;
        updatedAt?: unknown;
      };
      const resolvedLastUpdated =
        formatFirestoreDateIso(raw.updatedAt) ||
        (raw.publishedDate && raw.publishedDate.trim()) ||
        formatFirestoreDateIso(raw.createdAt) ||
        String(raw.year);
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
        lastUpdatedDate: resolvedLastUpdated,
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
  actorEmail: string,
  options?: { actorUid?: string; actorName?: string; skipCaseTimeline?: boolean }
): Promise<LegalAppointment> {
  const isNew = !appointment.id;
  const id = appointment.id || makeId('apt');
  const path = `firms/${firmId}/appointments/${id}`;
  const typeLabel = APPOINTMENT_TYPE_LABELS_AR[appointment.appointmentType] || 'موعد قانوني';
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
      if (data.caseId && !options?.skipCaseTimeline) {
        try {
          await addTimelineEvent(firmId, data.caseId, {
            eventType: 'appointment_added',
            summary: `إضافة موعد (${typeLabel}): ${data.title} بتاريخ ${data.date}${
              data.startTime ? ` (${data.startTime})` : ''
            }`,
            actorUid: options?.actorUid || appointment.createdByUid,
            actorName: options?.actorName || appointment.assignedToName || actorEmail,
          });
        } catch {
          // Appointment already saved; timeline sync is best-effort for linked case
        }
      }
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
      if (appointment.caseId && !options?.skipCaseTimeline) {
        try {
          await addTimelineEvent(firmId, appointment.caseId, {
            eventType: 'appointment_updated',
            summary: `تحديث موعد (${typeLabel}): ${appointment.title.trim()} (${appointment.date})`,
            actorUid: options?.actorUid || appointment.createdByUid,
            actorName: options?.actorName || appointment.assignedToName || actorEmail,
          });
        } catch {
          // Best-effort linked case timeline note
        }
      }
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
  timelineEvents: Array<
    TimelineEvent & {
      caseNumber: string;
      caseTitle: string;
      clientName: string;
      leadLawyerUid?: string;
      followUpByUid?: string;
    }
  >;
}

export async function loadFirmCaseSchedules(
  firmId: string,
  cases: LegalCase[]
): Promise<FirmCaseScheduleBundle> {
  const prioritized = [...cases].sort((a, b) => {
    const aInactive = a.status === 'closed' || a.status === 'archived' ? 1 : 0;
    const bInactive = b.status === 'closed' || b.status === 'archived' ? 1 : 0;
    return aInactive - bInactive;
  });
  const activeSlice = prioritized.slice(0, 100);
  const results = await Promise.all(
    activeSlice.map(async (c) => {
      const base = `firms/${firmId}/cases/${c.id}`;
      const [hSnap, tSnap, tlSnap] = await Promise.all([
        getDocs(query(collection(db, base, 'hearings'), orderBy('hearingDate', 'asc'), limit(30))),
        getDocs(query(collection(db, base, 'tasks'), orderBy('createdAt', 'desc'), limit(30))),
        getDocs(query(collection(db, base, 'timeline'), orderBy('createdAt', 'desc'), limit(15))),
      ]);
      return {
        caseMeta: c,
        hearings: hSnap.docs.map((d) => d.data() as CaseHearing),
        tasks: tSnap.docs.map((d) => d.data() as CaseTask),
        timelineEvents: tlSnap.docs.map((d) => d.data() as TimelineEvent),
      };
    })
  );

  const hearings: FirmCaseScheduleBundle['hearings'] = [];
  const tasks: FirmCaseScheduleBundle['tasks'] = [];
  const timelineEvents: FirmCaseScheduleBundle['timelineEvents'] = [];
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
      tasks.push({
        ...t,
        caseNumber: row.caseMeta.caseNumber,
        caseTitle: row.caseMeta.title,
        clientName: row.caseMeta.clientName,
      });
    }
    for (const tl of row.timelineEvents) {
      timelineEvents.push({
        ...tl,
        caseNumber: row.caseMeta.caseNumber,
        caseTitle: row.caseMeta.title,
        clientName: row.caseMeta.clientName,
        leadLawyerUid: row.caseMeta.leadLawyerUid,
        followUpByUid: row.caseMeta.followUpByUid,
      });
    }
  }
  return { hearings, tasks, timelineEvents };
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

// --- Custom Legal Clauses & Snippets Library ---
export async function listCustomClauses(firmId: string): Promise<CustomClause[]> {
  const path = `firms/${firmId}/customClauses`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(80))
    );
    return snap.docs.map((d) => d.data() as CustomClause);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveCustomClause(
  firmId: string,
  clause: Omit<CustomClause, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<CustomClause> {
  const isNew = !clause.id;
  const id = clause.id || makeId('cls');
  const path = `firms/${firmId}/customClauses/${id}`;
  const cleanTitle = clause.title.trim().slice(0, 200);
  const cleanContent = clause.content.trim().slice(0, 15000);
  const cleanAuthor = clause.createdByName.trim().slice(0, 150) || 'محامي المكتب';

  try {
    if (isNew) {
      const data: CustomClause = {
        id,
        title: cleanTitle,
        category: clause.category,
        content: cleanContent,
        createdByUid: clause.createdByUid,
        createdByName: cleanAuthor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'customClauses', id), data);
      await logAudit(firmId, {
        action: 'CUSTOM_CLAUSE_CREATED',
        resourceType: 'customClause',
        resourceId: id,
        actorUid: clause.createdByUid,
        actorEmail,
        details: `إضافة صياغة مخصصة لمكتبة المكتب: ${cleanTitle}`,
      });
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'customClauses', id), {
        title: cleanTitle,
        category: clause.category,
        content: cleanContent,
        updatedAt: serverTimestamp(),
      });
      return {
        ...clause,
        id,
        title: cleanTitle,
        content: cleanContent,
        createdByName: cleanAuthor,
      } as CustomClause;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCustomClause(firmId: string, clauseId: string): Promise<void> {
  const path = `firms/${firmId}/customClauses/${clauseId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'customClauses', clauseId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Trainee Supervision Workspace & Owner Communication ---
function toSortableMillis(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'number') return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts && typeof (ts as { seconds: number }).seconds === 'number') {
    return (ts as { seconds: number }).seconds * 1000;
  }
  return 0;
}

export async function listTraineeWorkItems(
  firmId: string,
  currentMember: FirmMember
): Promise<TraineeWorkItem[]> {
  const path = `firms/${firmId}/traineeTasks`;
  try {
    const isAdmin = currentMember.role === 'owner' || currentMember.role === 'partner';
    const q = isAdmin
      ? query(collection(db, path), orderBy('updatedAt', 'desc'), limit(120))
      : query(collection(db, path), where('traineeUid', '==', currentMember.uid), limit(80));
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as TraineeWorkItem);
    rows.sort((a, b) => toSortableMillis(b.updatedAt) - toSortableMillis(a.updatedAt));
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createTraineeWorkItem(
  firmId: string,
  input: {
    traineeUid: string;
    traineeName: string;
    title: string;
    instructions: string;
    caseId?: string;
    caseNumber?: string;
    caseTitle?: string;
    priority: TraineeWorkItem['priority'];
    dueDate?: string;
    createdByUid: string;
    createdByName: string;
  },
  actorEmail: string
): Promise<TraineeWorkItem> {
  const id = makeId('trtsk');
  const path = `firms/${firmId}/traineeTasks/${id}`;
  const cleanTitle = input.title.trim().slice(0, 250);
  const cleanInstructions = input.instructions.trim().slice(0, 4000);
  const cleanTraineeName = input.traineeName.trim().slice(0, 150) || 'المتدرب';

  try {
    const data: TraineeWorkItem = {
      id,
      traineeUid: input.traineeUid.trim().slice(0, 128),
      traineeName: cleanTraineeName,
      title: cleanTitle,
      instructions: cleanInstructions,
      ...(input.caseId ? { caseId: input.caseId.trim().slice(0, 128) } : {}),
      ...(input.caseNumber ? { caseNumber: input.caseNumber.trim().slice(0, 80) } : {}),
      ...(input.caseTitle ? { caseTitle: input.caseTitle.trim().slice(0, 250) } : {}),
      priority: input.priority,
      ...(input.dueDate ? { dueDate: input.dueDate.trim().slice(0, 40) } : {}),
      status: 'assigned',
      traineeReport: '',
      ownerFeedback: '',
      createdByUid: input.createdByUid,
      createdByName: input.createdByName.trim().slice(0, 150) || 'مالك المكتب',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'firms', firmId, 'traineeTasks', id), data);
    await logAudit(firmId, {
      action: 'TRAINEE_TASK_ASSIGNED',
      resourceType: 'traineeTask',
      resourceId: id,
      actorUid: input.createdByUid,
      actorEmail,
      details: `تكليف المتدرب (${cleanTraineeName}) بمهمة: ${cleanTitle}`,
    });
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function reviewTraineeWorkItem(
  firmId: string,
  taskId: string,
  updates: {
    status: TraineeWorkStatus;
    ownerFeedback: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/traineeTasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeTasks', taskId), {
      status: updates.status,
      ownerFeedback: updates.ownerFeedback.trim().slice(0, 4000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateTraineeWorkProgress(
  firmId: string,
  taskId: string,
  updates: {
    status: 'in_progress' | 'submitted';
    traineeReport: string;
  }
): Promise<void> {
  const path = `firms/${firmId}/traineeTasks/${taskId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'traineeTasks', taskId), {
      status: updates.status,
      traineeReport: updates.traineeReport.trim().slice(0, 8000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteTraineeWorkItem(firmId: string, taskId: string): Promise<void> {
  const path = `firms/${firmId}/traineeTasks/${taskId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'traineeTasks', taskId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listTraineeMessages(
  firmId: string,
  currentMember: FirmMember
): Promise<TraineeMessage[]> {
  const path = `firms/${firmId}/traineeMessages`;
  try {
    const isAdmin = currentMember.role === 'owner' || currentMember.role === 'partner';
    const q = isAdmin
      ? query(collection(db, path), orderBy('createdAt', 'desc'), limit(200))
      : query(collection(db, path), where('traineeUid', 'in', [currentMember.uid, 'all']), limit(150));
    const snap = await getDocs(q);
    const rows = snap.docs.map((d) => d.data() as TraineeMessage);
    rows.sort((a, b) => toSortableMillis(a.createdAt) - toSortableMillis(b.createdAt));
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function sendTraineeMessage(
  firmId: string,
  input: {
    traineeUid: string;
    traineeName: string;
    senderUid: string;
    senderName: string;
    senderRole: FirmRole;
    body: string;
    priority: 'normal' | 'urgent';
    caseId?: string;
    caseNumber?: string;
    workItemId?: string;
  }
): Promise<TraineeMessage> {
  const id = makeId('trmsg');
  const path = `firms/${firmId}/traineeMessages/${id}`;
  const isAdmin = input.senderRole === 'owner' || input.senderRole === 'partner';

  try {
    const data: TraineeMessage = {
      id,
      traineeUid: input.traineeUid.trim().slice(0, 128),
      traineeName: input.traineeName.trim().slice(0, 150) || 'المتدرب',
      senderUid: input.senderUid,
      senderName: input.senderName.trim().slice(0, 150) || 'عضو المكتب',
      senderRole: input.senderRole,
      body: input.body.trim().slice(0, 4000),
      priority: input.priority,
      ...(input.caseId ? { caseId: input.caseId.trim().slice(0, 128) } : {}),
      ...(input.caseNumber ? { caseNumber: input.caseNumber.trim().slice(0, 80) } : {}),
      ...(input.workItemId ? { workItemId: input.workItemId.trim().slice(0, 128) } : {}),
      readByOwner: isAdmin,
      readByTrainee: !isAdmin,
      createdAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'firms', firmId, 'traineeMessages', id), data);
    return data;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function markTraineeMessagesRead(
  firmId: string,
  messages: TraineeMessage[],
  readerIsAdmin: boolean
): Promise<void> {
  const field = readerIsAdmin ? 'readByOwner' : 'readByTrainee';
  const unread = messages.filter((m) => (readerIsAdmin ? !m.readByOwner : !m.readByTrainee));
  if (unread.length === 0) return;

  await Promise.all(
    unread.slice(0, 30).map(async (m) => {
      const path = `firms/${firmId}/traineeMessages/${m.id}`;
      try {
        await updateDoc(doc(db, 'firms', firmId, 'traineeMessages', m.id), {
          [field]: true,
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    })
  );
}

// --- Firm Work Rules & Internal Directives ---
export async function listFirmWorkRules(firmId: string): Promise<FirmWorkRule[]> {
  const path = `firms/${firmId}/workRules`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(100))
    );
    const rows = snap.docs.map((d) => d.data() as FirmWorkRule);
    rows.sort((a, b) => {
      if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
      return toSortableMillis(b.updatedAt) - toSortableMillis(a.updatedAt);
    });
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveFirmWorkRule(
  firmId: string,
  ruleInput: Omit<FirmWorkRule, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<FirmWorkRule> {
  const isNew = !ruleInput.id;
  const id = ruleInput.id || makeId('rule');
  const path = `firms/${firmId}/workRules/${id}`;
  const cleanTitle = ruleInput.title.trim().slice(0, 200);
  const cleanContent = ruleInput.content.trim().slice(0, 8000);
  const cleanEffectiveDate = (ruleInput.effectiveDate ?? '').trim().slice(0, 40);
  const cleanAuthor = ruleInput.createdByName.trim().slice(0, 150) || 'مالك المكتب';

  try {
    if (isNew) {
      const data: FirmWorkRule = {
        id,
        title: cleanTitle,
        category: ruleInput.category,
        audience: ruleInput.audience,
        enforcement: ruleInput.enforcement,
        content: cleanContent,
        ...(cleanEffectiveDate ? { effectiveDate: cleanEffectiveDate } : {}),
        isPinned: Boolean(ruleInput.isPinned),
        isActive: Boolean(ruleInput.isActive),
        createdByUid: ruleInput.createdByUid,
        createdByName: cleanAuthor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'workRules', id), data);
      await logAudit(firmId, {
        action: 'FIRM_WORK_RULE_CREATED',
        resourceType: 'workRule',
        resourceId: id,
        actorUid: ruleInput.createdByUid,
        actorEmail,
        details: `إضافة قاعدة/تعليمات عمل بالمكتب: ${cleanTitle}`,
      });
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'workRules', id), {
        title: cleanTitle,
        category: ruleInput.category,
        audience: ruleInput.audience,
        enforcement: ruleInput.enforcement,
        content: cleanContent,
        effectiveDate: cleanEffectiveDate,
        isPinned: Boolean(ruleInput.isPinned),
        isActive: Boolean(ruleInput.isActive),
        updatedAt: serverTimestamp(),
      });
      await logAudit(firmId, {
        action: 'FIRM_WORK_RULE_UPDATED',
        resourceType: 'workRule',
        resourceId: id,
        actorUid: ruleInput.createdByUid,
        actorEmail,
        details: `تحديث قاعدة/تعليمات عمل بالمكتب: ${cleanTitle}`,
      });
      return {
        ...ruleInput,
        id,
        title: cleanTitle,
        content: cleanContent,
        effectiveDate: cleanEffectiveDate || undefined,
        createdByName: cleanAuthor,
      } as FirmWorkRule;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function toggleFirmWorkRuleFlag(
  firmId: string,
  ruleId: string,
  updates: { isActive?: boolean; isPinned?: boolean }
): Promise<void> {
  const path = `firms/${firmId}/workRules/${ruleId}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.isActive === 'boolean') payload.isActive = updates.isActive;
    if (typeof updates.isPinned === 'boolean') payload.isPinned = updates.isPinned;
    await updateDoc(doc(db, 'firms', firmId, 'workRules', ruleId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteFirmWorkRule(firmId: string, ruleId: string): Promise<void> {
  const path = `firms/${firmId}/workRules/${ruleId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'workRules', ruleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Structured Firm Work & Hearing Schedules ---
export async function listFirmWorkSchedules(firmId: string): Promise<FirmWorkScheduleItem[]> {
  const path = `firms/${firmId}/workSchedules`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('scheduledDate', 'asc'), limit(200))
    );
    const rows = snap.docs.map((d) => d.data() as FirmWorkScheduleItem);
    rows.sort((a, b) => {
      const dateCmp = String(a.scheduledDate || '').localeCompare(String(b.scheduledDate || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(a.scheduledTime || '').localeCompare(String(b.scheduledTime || ''));
    });
    return rows;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveFirmWorkScheduleItem(
  firmId: string,
  itemInput: Omit<FirmWorkScheduleItem, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<FirmWorkScheduleItem> {
  const isNew = !itemInput.id;
  const id = itemInput.id || makeId('sch');
  const path = `firms/${firmId}/workSchedules/${id}`;

  const cleanTitle = itemInput.title.trim().slice(0, 250);
  const cleanDate = itemInput.scheduledDate.trim().slice(0, 40);
  const cleanTime = (itemInput.scheduledTime ?? '').trim().slice(0, 20);
  const cleanCourt = itemInput.court.trim().slice(0, 200);
  const cleanCircuit = (itemInput.circuit ?? '').trim().slice(0, 150);
  const cleanLawyerUid = (itemInput.assignedLawyerUid ?? '').trim().slice(0, 128);
  const cleanLawyerName = itemInput.assignedLawyerName.trim().slice(0, 150) || 'محامي المكتب';
  const cleanAction = itemInput.requiredAction.trim().slice(0, 2000);
  const cleanCaseId = (itemInput.caseId ?? '').trim().slice(0, 128);
  const cleanCaseNumber = (itemInput.caseNumber ?? '').trim().slice(0, 80);
  const cleanCaseTitle = (itemInput.caseTitle ?? '').trim().slice(0, 250);
  const cleanSentNote = (itemInput.sentToTraineesNote ?? '').trim().slice(0, 150);
  const cleanAuthor = itemInput.createdByName.trim().slice(0, 150) || 'مالك المكتب';

  try {
    if (isNew) {
      const data: FirmWorkScheduleItem = {
        id,
        itemType: itemInput.itemType,
        title: cleanTitle,
        scheduledDate: cleanDate,
        ...(cleanTime ? { scheduledTime: cleanTime } : {}),
        court: cleanCourt,
        ...(cleanCircuit ? { circuit: cleanCircuit } : {}),
        ...(cleanLawyerUid ? { assignedLawyerUid: cleanLawyerUid } : {}),
        assignedLawyerName: cleanLawyerName,
        requiredAction: cleanAction,
        ...(cleanCaseId ? { caseId: cleanCaseId } : {}),
        ...(cleanCaseNumber ? { caseNumber: cleanCaseNumber } : {}),
        ...(cleanCaseTitle ? { caseTitle: cleanCaseTitle } : {}),
        status: itemInput.status,
        ...(cleanSentNote ? { sentToTraineesNote: cleanSentNote } : {}),
        createdByUid: itemInput.createdByUid,
        createdByName: cleanAuthor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'workSchedules', id), data);
      await logAudit(firmId, {
        action: 'WORK_SCHEDULE_CREATED',
        resourceType: 'workSchedule',
        resourceId: id,
        actorUid: itemInput.createdByUid,
        actorEmail,
        details: `إضافة ${cleanTitle} (${cleanDate}) · ${cleanCourt} · المتابع: ${cleanLawyerName}`,
      });
      return data;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'workSchedules', id), {
        itemType: itemInput.itemType,
        title: cleanTitle,
        scheduledDate: cleanDate,
        scheduledTime: cleanTime,
        court: cleanCourt,
        circuit: cleanCircuit,
        assignedLawyerUid: cleanLawyerUid,
        assignedLawyerName: cleanLawyerName,
        requiredAction: cleanAction,
        caseId: cleanCaseId,
        caseNumber: cleanCaseNumber,
        caseTitle: cleanCaseTitle,
        status: itemInput.status,
        sentToTraineesNote: cleanSentNote,
        updatedAt: serverTimestamp(),
      });
      return {
        ...itemInput,
        id,
        title: cleanTitle,
        scheduledDate: cleanDate,
        scheduledTime: cleanTime || undefined,
        court: cleanCourt,
        circuit: cleanCircuit || undefined,
        assignedLawyerUid: cleanLawyerUid || undefined,
        assignedLawyerName: cleanLawyerName,
        requiredAction: cleanAction,
        caseId: cleanCaseId || undefined,
        caseNumber: cleanCaseNumber || undefined,
        caseTitle: cleanCaseTitle || undefined,
        sentToTraineesNote: cleanSentNote || undefined,
        createdByName: cleanAuthor,
      } as FirmWorkScheduleItem;
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateFirmWorkScheduleStatus(
  firmId: string,
  scheduleId: string,
  status: WorkScheduleStatus
): Promise<void> {
  const path = `firms/${firmId}/workSchedules/${scheduleId}`;
  try {
    await updateDoc(doc(db, 'firms', firmId, 'workSchedules', scheduleId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function markFirmWorkSchedulesSentToTrainees(
  firmId: string,
  scheduleIds: string[],
  note: string
): Promise<void> {
  const cleanNote = note.trim().slice(0, 150);
  await Promise.all(
    scheduleIds.slice(0, 40).map(async (scheduleId) => {
      const path = `firms/${firmId}/workSchedules/${scheduleId}`;
      try {
        await updateDoc(doc(db, 'firms', firmId, 'workSchedules', scheduleId), {
          sentToTraineesNote: cleanNote,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    })
  );
}

export async function deleteFirmWorkScheduleItem(firmId: string, scheduleId: string): Promise<void> {
  const path = `firms/${firmId}/workSchedules/${scheduleId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'workSchedules', scheduleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Firm Legal Consultations ---
export async function listConsultations(firmId: string): Promise<LegalConsultation[]> {
  const path = `firms/${firmId}/consultations`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(80))
    );
    return snap.docs.map((d) => d.data() as LegalConsultation);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveConsultation(
  firmId: string,
  item: Omit<LegalConsultation, 'id' | 'createdDate' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdDate?: string;
  },
  actorEmail: string
): Promise<LegalConsultation> {
  const isNew = !item.id;
  const id = item.id || makeId('cons');
  const path = `firms/${firmId}/consultations/${id}`;

  const cleanTitle = item.title.trim().slice(0, 250);
  const cleanQuestion = item.question.trim().slice(0, 6000);
  const cleanAnswer = item.expertAnswer.trim().slice(0, 20000);
  const cleanBasis = item.yemeniLawBasis.trim().slice(0, 2000);
  const cleanAuthorName = item.authorName.trim().slice(0, 150) || 'محامي المكتب';
  const cleanTags = item.tags
    .map((t) => t.trim().slice(0, 50))
    .filter(Boolean)
    .slice(0, 12);
  const cleanDate = (item.createdDate || new Date().toISOString().slice(0, 10)).slice(0, 40);

  try {
    if (isNew) {
      const payload: LegalConsultation = {
        id,
        category: item.category,
        title: cleanTitle,
        question: cleanQuestion,
        expertAnswer: cleanAnswer,
        yemeniLawBasis: cleanBasis,
        authorUid: item.authorUid,
        authorName: cleanAuthorName,
        ...(item.clientId ? { clientId: item.clientId.slice(0, 128) } : {}),
        ...(item.clientName ? { clientName: item.clientName.trim().slice(0, 200) } : {}),
        ...(item.caseId ? { caseId: item.caseId.slice(0, 128) } : {}),
        ...(item.caseNumber ? { caseNumber: item.caseNumber.trim().slice(0, 80) } : {}),
        tags: cleanTags,
        status: item.status,
        createdDate: cleanDate,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'consultations', id), payload);
      await logAudit(firmId, {
        action: 'CONSULTATION_CREATED',
        resourceType: 'consultation',
        resourceId: id,
        actorUid: item.authorUid,
        actorEmail,
        details: `حفظ استشارة قانونية: ${cleanTitle}`,
      });
      return payload;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'consultations', id), {
        category: item.category,
        title: cleanTitle,
        question: cleanQuestion,
        expertAnswer: cleanAnswer,
        yemeniLawBasis: cleanBasis,
        clientId: (item.clientId || '').slice(0, 128),
        clientName: (item.clientName || '').trim().slice(0, 200),
        caseId: (item.caseId || '').slice(0, 128),
        caseNumber: (item.caseNumber || '').trim().slice(0, 80),
        tags: cleanTags,
        status: item.status,
        updatedAt: serverTimestamp(),
      });
      return {
        ...item,
        id,
        title: cleanTitle,
        question: cleanQuestion,
        expertAnswer: cleanAnswer,
        yemeniLawBasis: cleanBasis,
        authorName: cleanAuthorName,
        tags: cleanTags,
        createdDate: cleanDate,
      };
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteConsultation(firmId: string, consultationId: string): Promise<void> {
  const path = `firms/${firmId}/consultations/${consultationId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'consultations', consultationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Client Billing, Fee Agreements & Receipts ---
export async function listFeeAgreements(firmId: string): Promise<FeeAgreement[]> {
  const path = `firms/${firmId}/feeAgreements`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(120))
    );
    return snap.docs.map((d) => d.data() as FeeAgreement);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveFeeAgreement(
  firmId: string,
  input: Omit<FeeAgreement, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<FeeAgreement> {
  const isNew = !input.id;
  const id = input.id || makeId('fee');
  const path = `firms/${firmId}/feeAgreements/${id}`;

  const cleanNumber = input.agreementNumber.trim().slice(0, 60) || `FEE-${Date.now().toString().slice(-5)}`;
  const cleanClientName = input.clientName.trim().slice(0, 200) || 'موكل المكتب';
  const cleanTitle = input.title.trim().slice(0, 250);
  const cleanCaseId = (input.caseId ?? '').trim().slice(0, 128);
  const cleanCaseNumber = (input.caseNumber ?? '').trim().slice(0, 80);
  const cleanDueDate = (input.dueDate ?? '').trim().slice(0, 40);
  const cleanNotes = (input.notes ?? '').trim().slice(0, 4000);
  const cleanAuthorName = input.createdByName.trim().slice(0, 150) || 'عضو المكتب';
  const safeTotal = Math.max(0, Math.min(10_000_000_000, Number(input.totalAmount) || 0));

  try {
    if (isNew) {
      const payload: FeeAgreement = {
        id,
        agreementNumber: cleanNumber,
        clientId: input.clientId.slice(0, 128),
        clientName: cleanClientName,
        ...(cleanCaseId ? { caseId: cleanCaseId } : {}),
        ...(cleanCaseNumber ? { caseNumber: cleanCaseNumber } : {}),
        title: cleanTitle,
        agreementType: input.agreementType,
        totalAmount: safeTotal,
        currency: input.currency,
        status: input.status,
        signedDate: input.signedDate.slice(0, 40),
        ...(cleanDueDate ? { dueDate: cleanDueDate } : {}),
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        createdByUid: input.createdByUid,
        createdByName: cleanAuthorName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'feeAgreements', id), payload);
      await logAudit(firmId, {
        action: 'FEE_AGREEMENT_CREATED',
        resourceType: 'feeAgreement',
        resourceId: id,
        actorUid: input.createdByUid,
        actorEmail,
        details: `إنشاء اتفاقية أتعاب (${cleanNumber}) للموكل ${cleanClientName}`,
      });
      return payload;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'feeAgreements', id), {
        agreementNumber: cleanNumber,
        clientId: input.clientId.slice(0, 128),
        clientName: cleanClientName,
        caseId: cleanCaseId,
        caseNumber: cleanCaseNumber,
        title: cleanTitle,
        agreementType: input.agreementType,
        totalAmount: safeTotal,
        currency: input.currency,
        status: input.status,
        signedDate: input.signedDate.slice(0, 40),
        dueDate: cleanDueDate,
        notes: cleanNotes,
        updatedAt: serverTimestamp(),
      });
      return {
        ...input,
        id,
        agreementNumber: cleanNumber,
        clientName: cleanClientName,
        title: cleanTitle,
        totalAmount: safeTotal,
        caseId: cleanCaseId || undefined,
        caseNumber: cleanCaseNumber || undefined,
        dueDate: cleanDueDate || undefined,
        notes: cleanNotes || undefined,
        createdByName: cleanAuthorName,
      };
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteFeeAgreement(firmId: string, agreementId: string): Promise<void> {
  const path = `firms/${firmId}/feeAgreements/${agreementId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'feeAgreements', agreementId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function listFeePayments(firmId: string): Promise<FeePayment[]> {
  const path = `firms/${firmId}/feePayments`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(200))
    );
    return snap.docs.map((d) => d.data() as FeePayment);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function recordFeePayment(
  firmId: string,
  input: Omit<FeePayment, 'id' | 'createdAt'> & { nextAgreementStatus?: FeeAgreement['status'] },
  actorEmail: string
): Promise<FeePayment> {
  const id = makeId('rcpt');
  const path = `firms/${firmId}/feePayments/${id}`;

  const cleanReceiptNumber = input.receiptNumber.trim().slice(0, 60) || `RC-${Date.now().toString().slice(-6)}`;
  const cleanAgreementTitle = (input.agreementTitle ?? '').trim().slice(0, 250);
  const cleanClientName = input.clientName.trim().slice(0, 200) || 'موكل المكتب';
  const cleanCaseId = (input.caseId ?? '').trim().slice(0, 128);
  const cleanCaseNumber = (input.caseNumber ?? '').trim().slice(0, 80);
  const cleanReceivedBy = input.receivedByName.trim().slice(0, 150) || 'محصل المكتب';
  const cleanNotes = (input.notes ?? '').trim().slice(0, 2000);
  const safeAmount = Math.max(0.01, Math.min(10_000_000_000, Number(input.amount) || 0));

  const payload: FeePayment = {
    id,
    receiptNumber: cleanReceiptNumber,
    agreementId: input.agreementId.slice(0, 128),
    ...(cleanAgreementTitle ? { agreementTitle: cleanAgreementTitle } : {}),
    clientId: input.clientId.slice(0, 128),
    clientName: cleanClientName,
    ...(cleanCaseId ? { caseId: cleanCaseId } : {}),
    ...(cleanCaseNumber ? { caseNumber: cleanCaseNumber } : {}),
    amount: safeAmount,
    currency: input.currency,
    paymentMethod: input.paymentMethod,
    paymentDate: input.paymentDate.slice(0, 40),
    receivedByName: cleanReceivedBy,
    ...(cleanNotes ? { notes: cleanNotes } : {}),
    createdByUid: input.createdByUid,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'firms', firmId, 'feePayments', id), payload);
    if (input.nextAgreementStatus) {
      batch.update(doc(db, 'firms', firmId, 'feeAgreements', input.agreementId), {
        status: input.nextAgreementStatus,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    await logAudit(firmId, {
      action: 'FEE_PAYMENT_RECORDED',
      resourceType: 'feePayment',
      resourceId: id,
      actorUid: input.createdByUid,
      actorEmail,
      details: `سند قبض (${cleanReceiptNumber}) بمبلغ ${safeAmount} ${input.currency} من ${cleanClientName}`,
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteFeePayment(firmId: string, paymentId: string): Promise<void> {
  const path = `firms/${firmId}/feePayments/${paymentId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'feePayments', paymentId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Powers of Attorney Registry ---
export async function listPowersOfAttorney(firmId: string): Promise<PowerOfAttorney[]> {
  const path = `firms/${firmId}/powersOfAttorney`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(120))
    );
    return snap.docs.map((d) => d.data() as PowerOfAttorney);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function savePowerOfAttorney(
  firmId: string,
  input: Omit<PowerOfAttorney, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  actorEmail: string
): Promise<PowerOfAttorney> {
  const isNew = !input.id;
  const id = input.id || makeId('poa');
  const path = `firms/${firmId}/powersOfAttorney/${id}`;

  const cleanNumber = input.poaNumber.trim().slice(0, 80);
  const cleanClientName = input.clientName.trim().slice(0, 200) || 'موكل المكتب';
  const cleanAttorneys = input.attorneyNames.trim().slice(0, 400);
  const cleanAuthority = input.issuingAuthority.trim().slice(0, 250);
  const cleanIssueDate = input.issueDate.trim().slice(0, 40);
  const cleanExpiryDate = (input.expiryDate ?? '').trim().slice(0, 40);
  const cleanAuthorities = input.authorities.slice(0, 12);
  const cleanCaseId = (input.caseId ?? '').trim().slice(0, 128);
  const cleanCaseNumber = (input.caseNumber ?? '').trim().slice(0, 80);
  const cleanNotes = (input.notes ?? '').trim().slice(0, 4000);
  const cleanCreatedByName = input.createdByName.trim().slice(0, 150) || 'محامي المكتب';

  try {
    if (isNew) {
      const payload: PowerOfAttorney = {
        id,
        poaNumber: cleanNumber,
        poaType: input.poaType,
        clientId: input.clientId.slice(0, 128),
        clientName: cleanClientName,
        attorneyNames: cleanAttorneys,
        issuingAuthority: cleanAuthority,
        issueDate: cleanIssueDate,
        ...(cleanExpiryDate ? { expiryDate: cleanExpiryDate } : {}),
        status: input.status,
        authorities: cleanAuthorities,
        ...(cleanCaseId ? { caseId: cleanCaseId } : {}),
        ...(cleanCaseNumber ? { caseNumber: cleanCaseNumber } : {}),
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        createdByUid: input.createdByUid,
        createdByName: cleanCreatedByName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(doc(db, 'firms', firmId, 'powersOfAttorney', id), payload);
      await logAudit(firmId, {
        action: 'POA_CREATED',
        resourceType: 'powerOfAttorney',
        resourceId: id,
        actorUid: input.createdByUid,
        actorEmail,
        details: `قيد وكالة شرعية رقم ${cleanNumber} للموكل ${cleanClientName}`,
      });
      return payload;
    } else {
      await updateDoc(doc(db, 'firms', firmId, 'powersOfAttorney', id), {
        poaNumber: cleanNumber,
        poaType: input.poaType,
        clientId: input.clientId.slice(0, 128),
        clientName: cleanClientName,
        attorneyNames: cleanAttorneys,
        issuingAuthority: cleanAuthority,
        issueDate: cleanIssueDate,
        expiryDate: cleanExpiryDate,
        status: input.status,
        authorities: cleanAuthorities,
        caseId: cleanCaseId,
        caseNumber: cleanCaseNumber,
        notes: cleanNotes,
        updatedAt: serverTimestamp(),
      });
      return {
        ...input,
        id,
        poaNumber: cleanNumber,
        clientName: cleanClientName,
        attorneyNames: cleanAttorneys,
        issuingAuthority: cleanAuthority,
        issueDate: cleanIssueDate,
        expiryDate: cleanExpiryDate || undefined,
        authorities: cleanAuthorities,
        caseId: cleanCaseId || undefined,
        caseNumber: cleanCaseNumber || undefined,
        notes: cleanNotes || undefined,
        createdByName: cleanCreatedByName,
      };
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deletePowerOfAttorney(firmId: string, poaId: string): Promise<void> {
  const path = `firms/${firmId}/powersOfAttorney/${poaId}`;
  try {
    await deleteDoc(doc(db, 'firms', firmId, 'powersOfAttorney', poaId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Shareable Encrypted Client Portal Links ---
export async function listClientPortalLinks(firmId: string): Promise<ClientPortalLink[]> {
  const path = `firms/${firmId}/clientPortalLinks`;
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(80))
    );
    return snap.docs.map((d) => d.data() as ClientPortalLink);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveClientPortalLink(params: {
  firmId: string;
  firmName: string;
  link: Omit<ClientPortalLink, 'createdAt' | 'updatedAt'>;
  encrypted: {
    encryptedPayload: string;
    saltHex: string;
    ivHex: string;
  };
  isNew: boolean;
  actorEmail: string;
}): Promise<ClientPortalLink> {
  const { firmId, firmName, link, encrypted, isNew, actorEmail } = params;
  const linkId = link.id;
  const path = `firms/${firmId}/clientPortalLinks/${linkId}`;

  const cleanLabel = link.label.trim().slice(0, 200);
  const cleanPin = link.pinCode.trim().slice(0, 16);
  const cleanClientName = link.clientName.trim().slice(0, 200);
  const cleanAuthor = link.createdByName.trim().slice(0, 150) || 'محامي المكتب';
  const cleanFirmName = firmName.trim().slice(0, 200) || 'مكتب المحاماة';

  try {
    const batch = writeBatch(db);
    const firmLinkRef = doc(db, 'firms', firmId, 'clientPortalLinks', linkId);
    const publicRef = doc(db, 'clientPortalLinks', linkId);

    if (isNew) {
      const firmRecord: ClientPortalLink = {
        ...link,
        label: cleanLabel,
        pinCode: cleanPin,
        clientName: cleanClientName,
        createdByName: cleanAuthor,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const publicRecord: PublicClientPortalRecord = {
        id: linkId,
        firmId,
        firmName: cleanFirmName,
        expiresAt: link.expiresAt,
        isActive: link.isActive,
        encryptedPayload: encrypted.encryptedPayload,
        saltHex: encrypted.saltHex,
        ivHex: encrypted.ivHex,
        createdByUid: link.createdByUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      batch.set(firmLinkRef, firmRecord);
      batch.set(publicRef, publicRecord);
      await batch.commit();

      await logAudit(firmId, {
        action: 'CLIENT_PORTAL_LINK_CREATED',
        resourceType: 'clientPortalLink',
        resourceId: linkId,
        actorUid: link.createdByUid,
        actorEmail,
        details: `إنشاء رابط متابعة مؤمن للموكل ${cleanClientName} (${cleanLabel})`,
      });
      return firmRecord;
    } else {
      batch.update(firmLinkRef, {
        label: cleanLabel,
        pinCode: cleanPin,
        includeFees: link.includeFees,
        includePoa: link.includePoa,
        expiresAt: link.expiresAt,
        isActive: link.isActive,
        updatedAt: serverTimestamp(),
      });
      batch.update(publicRef, {
        firmName: cleanFirmName,
        expiresAt: link.expiresAt,
        isActive: link.isActive,
        encryptedPayload: encrypted.encryptedPayload,
        saltHex: encrypted.saltHex,
        ivHex: encrypted.ivHex,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      return {
        ...link,
        label: cleanLabel,
        pinCode: cleanPin,
        clientName: cleanClientName,
        createdByName: cleanAuthor,
      };
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function revokeClientPortalLink(
  firmId: string,
  linkId: string,
  actorUid: string,
  actorEmail: string
): Promise<void> {
  const path = `firms/${firmId}/clientPortalLinks/${linkId}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'firms', firmId, 'clientPortalLinks', linkId), {
      isActive: false,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'clientPortalLinks', linkId), {
      isActive: false,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    await logAudit(firmId, {
      action: 'CLIENT_PORTAL_LINK_REVOKED',
      resourceType: 'clientPortalLink',
      resourceId: linkId,
      actorUid,
      actorEmail,
      details: 'إلغاء صلاحية رابط متابعة الموكل',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fetchPublicClientPortalRecord(
  tokenId: string
): Promise<PublicClientPortalRecord | null> {
  const cleanId = tokenId.trim();
  if (!cleanId || cleanId.length < 20) return null;
  const path = `clientPortalLinks/${cleanId}`;
  try {
    const snap = await getDoc(doc(db, 'clientPortalLinks', cleanId));
    if (!snap.exists()) return null;
    return snap.data() as PublicClientPortalRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}



