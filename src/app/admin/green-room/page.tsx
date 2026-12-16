'use client';

import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { AdminLayout } from '@/components/layout/AdminLayout';
import { useFest } from '@/context/FestContext';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { getSupabaseAccessToken } from '@/lib/supabase/clientAuth';
import { GreenRoomScanner } from '@/components/domain/GreenRoomScanner';
import { GreenRoomCodeSlip } from '@/components/domain/GreenRoomCodeSlip';
import { GreenRoomCodeReveal } from '@/components/domain/GreenRoomCodeReveal';
import { primeWheelAudio } from '@/lib/wheelSound';
import { GroupRosterDisplay } from '@/components/domain/GroupRosterDisplay';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import {
  FirestoreGreenRoomAssignment,
  FirestoreGreenRoomReport,
  GreenRoomContestantStatus,
  GreenRoomPhaseState,
} from '@/types/firestore';
import { indexToCodeLetter } from '@/domain/greenRoom';
import {
  DoorOpen,
  Search,
  CheckCircle2,
  AlertTriangle,
  Printer,
  Edit2,
  Plus,
  Shuffle,
  Sparkles,
  Lock,
  RotateCcw,
  UserCheck,
  Clock,
} from 'lucide-react';

export default function GreenRoomPage() {
  const { competitions, registrations, registrationsSyncState, participants, schedules, scopedHeaders } = useFest();

  const [selectedCompId, setSelectedCompId] = useState<string>('');
  const [competitionSearch, setCompetitionSearch] = useState<string>('');
  const [competitionPickerOpen, setCompetitionPickerOpen] = useState<boolean>(false);
  const [roster, setRoster] = useState<FirestoreGreenRoomAssignment[]>([]);
  const [reports, setReports] = useState<FirestoreGreenRoomReport[]>([]);
  const [phase, setPhase] = useState<GreenRoomPhaseState>({
    competitionId: '',
    reportingStatus: 'OPEN',
    reportedCount: 0,
    markingLocked: false,
  });
  const [loadingRoster, setLoadingRoster] = useState<boolean>(false);
  const [canProvisionStaff, setCanProvisionStaff] = useState(false);

  // Two-stage transition & reporting checklist state
  const [isUpdatingPhase, setIsUpdatingPhase] = useState<boolean>(false);
  const [isAllocatingBatch, setIsAllocatingBatch] = useState<boolean>(false);
  const [reportingRegistrationId, setReportingRegistrationId] = useState<string>('');
  const [reportFilter, setReportFilter] = useState<'ALL' | 'REPORTED' | 'NOT_REPORTED'>('ALL');
  const [reportSearch, setReportSearch] = useState<string>('');
  const [reopenConfirmModalOpen, setReopenConfirmModalOpen] = useState<boolean>(false);
  const [lateArrivalPrompt, setLateArrivalPrompt] = useState<{
    identifier: string;
    method: 'QR_SCAN' | 'MANUAL_LOOKUP';
    message: string;
  } | null>(null);

  // Manual search state
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedManualRegistrationId, setSelectedManualRegistrationId] = useState<string>('');
  const [isCheckingIn, setIsCheckingIn] = useState<boolean>(false);
  const checkInInFlightRef = useRef(false);
  const competitionPickerRef = useRef<HTMLDivElement>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modals state
  const [slipModalOpen, setSlipModalOpen] = useState<boolean>(false);
  const [codeReveal, setCodeReveal] = useState<{ assignment: FirestoreGreenRoomAssignment; isExisting: boolean } | null>(null);
  const [completeCompetitionModalOpen, setCompleteCompetitionModalOpen] = useState(false);
  const [isCompletingCompetition, setIsCompletingCompetition] = useState(false);
  const [reopenCompetitionModalOpen, setReopenCompetitionModalOpen] = useState(false);
  const [isReopeningCompetition, setIsReopeningCompetition] = useState(false);
  const [selectedAssignmentForSlip, setSelectedAssignmentForSlip] = useState<FirestoreGreenRoomAssignment | null>(null);

  const [reassignModalOpen, setReassignModalOpen] = useState<boolean>(false);
  const [reassignTarget, setReassignTarget] = useState<FirestoreGreenRoomAssignment | null>(null);
  const [newCodeInput, setNewCodeInput] = useState<string>('');
  const [reassignReason, setReassignReason] = useState<string>('');
  const [isReassigning, setIsReassigning] = useState<boolean>(false);

  const [provisionStaffModalOpen, setProvisionStaffModalOpen] = useState<boolean>(false);
  const [staffEmail, setStaffEmail] = useState<string>('');
  const [staffDisplayName, setStaffDisplayName] = useState<string>('');
  const [staffPassword, setStaffPassword] = useState<string>('');
  const [isProvisioningStaff, setIsProvisioningStaff] = useState<boolean>(false);

  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [rosterSearch, setRosterSearch] = useState<string>('');

  useEffect(() => {
    if (!competitionPickerOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (competitionPickerRef.current && !competitionPickerRef.current.contains(event.target as Node)) {
        setCompetitionPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [competitionPickerOpen]);

  // Restrict staff provisioning UI to Chief Administrator. The API separately
  // enforces this permission using authoritative Postgres role validation.
  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    let active = true;

    const checkStaffRole = async (token?: string | null) => {
      if (!token) {
        if (active) setCanProvisionStaff(false);
        return;
      }
      try {
        const res = await fetch('/api/auth/staff-login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({}),
          cache: 'no-store',
        });
        const data = await res.json().catch(() => ({}));
        if (active) {
          setCanProvisionStaff(data?.role === 'ADMIN' || data?.role === 'SUPER_ADMIN');
        }
      } catch {
        if (active) setCanProvisionStaff(false);
      }
    };

    void getSupabaseAccessToken().then(checkStaffRole);
    const { data: authSub } = supabase.auth.onAuthStateChange((_event, session) => {
      void checkStaffRole(session?.access_token ?? null);
    });
    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, []);

  const effectiveCompId = useMemo(() => {
    if (!competitions.length) return '';
    if (selectedCompId && competitions.some(comp => comp.id === selectedCompId)) {
      return selectedCompId;
    }
    return competitions[0]?.id || '';
  }, [competitions, selectedCompId]);

  const selectedCompetition = useMemo(() => {
    return competitions.find(c => c.id === effectiveCompId) || null;
  }, [competitions, effectiveCompId]);

  const filteredCompetitions = useMemo(() => {
    const term = competitionSearch.trim().toLowerCase();
    if (!term) return competitions;
    return competitions.filter(comp =>
      [comp.code, comp.name, comp.categoryName, comp.stageName, comp.type]
        .some(value => String(value || '').toLowerCase().includes(term))
    );
  }, [competitions, competitionSearch]);

  // Approved registrations for current competition
  const currentCompRegistrations = useMemo(() => {
    if (!selectedCompetition) return [];
    return registrations.filter(r => r.competitionId === selectedCompetition.id && r.status === 'APPROVED');
  }, [registrations, selectedCompetition]);

  const loadRoster = useCallback(async (compId: string) => {
    const token = await getSupabaseAccessToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/admin/green-room/roster?competitionId=${encodeURIComponent(compId)}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not load Green Room lineup.');
      }
      const items = Array.isArray(data.roster) ? (data.roster as FirestoreGreenRoomAssignment[]) : [];
      items.sort((a, b) => (a.codeIndex ?? 0) - (b.codeIndex ?? 0));
      const reportItems = Array.isArray(data.reports) ? (data.reports as FirestoreGreenRoomReport[]) : [];
      setRoster(items);
      setReports(reportItems);
      if (data.phase && typeof data.phase === 'object') {
        setPhase(data.phase as GreenRoomPhaseState);
      } else {
        setPhase({
          competitionId: compId,
          reportingStatus: items.length > 0 ? 'CODES_ALLOCATED' : 'OPEN',
          reportedCount: items.length,
          markingLocked: false,
        });
      }
      setLoadingRoster(false);
    } catch (error) {
      console.warn('[GreenRoomPage] loadRoster error:', error);
      setRoster([]);
      setReports([]);
      setLoadingRoster(false);
      setFeedbackMessage({
        type: 'error',
        text: `Could not load the Green Room lineup: ${error instanceof Error ? error.message : 'Unknown error'}`,
      });
    }
  }, []);

  // Realtime subscription to assignments, reports, and counters for selected competition
  useEffect(() => {
    if (!effectiveCompId) return;
    setLoadingRoster(true);
    void loadRoster(effectiveCompId);

    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    const channel = supabase
      .channel(`green-room-roster-${effectiveCompId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'green_room_assignments',
          filter: `competition_id=eq.${effectiveCompId}`,
        },
        () => {
          void loadRoster(effectiveCompId);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'green_room_reports',
          filter: `competition_id=eq.${effectiveCompId}`,
        },
        () => {
          void loadRoster(effectiveCompId);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'green_room_counters',
          filter: `competition_id=eq.${effectiveCompId}`,
        },
        () => {
          void loadRoster(effectiveCompId);
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [effectiveCompId, loadRoster]);

  // Candidate matches for manual search (supports solo contestants as well as group leaders & members)
  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || !selectedCompetition) return [];

    return currentCompRegistrations.filter(r => {
      const matchName = (r.participantName || '').toLowerCase().includes(q);
      const matchChest = (r.chestNumber || '').toLowerCase().includes(q);
      const matchCode = (r.code || '').toLowerCase().includes(q);
      const matchTeam = (r.teamName || '').toLowerCase().includes(q) || (r.teamCode || '').toLowerCase().includes(q);
      const matchGroupMembers = (r.groupMemberSnapshots || []).some(member =>
        (member.name || '').toLowerCase().includes(q) || (member.bib || '').toLowerCase().includes(q)
      );
      return matchName || matchChest || matchCode || matchTeam || matchGroupMembers;
    }).slice(0, 5);
  }, [searchQuery, currentCompRegistrations, selectedCompetition]);

  const registrationById = useMemo(
    () => new Map(currentCompRegistrations.map(registration => [registration.id, registration])),
    [currentCompRegistrations]
  );

  const participantById = useMemo(
    () => new Map(participants.map(participant => [participant.id, participant])),
    [participants]
  );

  const resolveRegistrationDisplayName = (reg: {
    participantId?: string;
    groupLeaderId?: string;
    type?: string;
    participantName?: string;
  }) => {
    const primaryId = reg.groupLeaderId || reg.participantId;
    const live = primaryId ? participantById.get(primaryId) : undefined;
    if (live?.name) {
      return reg.type === 'GROUP' ? `${live.name} & Team` : live.name;
    }
    return reg.participantName || '';
  };

  const resolveAssignmentDisplayName = (item: FirestoreGreenRoomAssignment) => {
    const fallbackReg = registrationById.get(item.registrationId);
    const primaryId =
      item.groupLeaderId ||
      item.participantId ||
      fallbackReg?.groupLeaderId ||
      fallbackReg?.participantId;
    const live = primaryId ? participantById.get(primaryId) : undefined;
    if (live?.name) {
      return item.type === 'GROUP' ? `${live.name} & Team` : live.name;
    }
    return item.participantName;
  };

  const selectedManualRegistration = useMemo(
    () => currentCompRegistrations.find(registration => registration.id === selectedManualRegistrationId) || null,
    [currentCompRegistrations, selectedManualRegistrationId]
  );

  useEffect(() => {
    setSearchQuery('');
    setSelectedManualRegistrationId('');
    setReportSearch('');
    setReportFilter('ALL');
  }, [effectiveCompId]);

  // Helper to get auth ID token
  const getIdToken = async (): Promise<string> => {
    const token = await getSupabaseAccessToken();
    if (!token) throw new Error('Not authenticated.');
    return token;
  };

  // Stage 1: Reporting OR Stage 2: Code Letter check-in / wheel reveal / Option A late arrival.
  const handlePerformCheckIn = async (
    identifier: string,
    method: 'QR_SCAN' | 'MANUAL_LOOKUP' = 'MANUAL_LOOKUP',
    options?: { allowLateArrival?: boolean }
  ) => {
    if (!selectedCompetition || !identifier.trim() || checkInInFlightRef.current || codeReveal) return;

    const isReportingOpen = phase.reportingStatus === 'OPEN';
    if (!isReportingOpen) {
      primeWheelAudio();
    }

    checkInInFlightRef.current = true;
    setIsCheckingIn(true);
    setFeedbackMessage(null);

    try {
      const token = await getIdToken();

      if (isReportingOpen) {
        const res = await fetch('/api/admin/green-room/report', {
          method: 'POST',
          headers: scopedHeaders({
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          }),
          body: JSON.stringify({
            competitionId: selectedCompetition.id,
            participantIdentifier: identifier,
            checkInMethod: method,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Failed to mark contestant as Reported.');
        }
        setFeedbackMessage({
          type: 'success',
          text: data.message || 'Contestant marked Reported in Stage 1.',
        });
        setSearchQuery('');
        setSelectedManualRegistrationId('');
        await loadRoster(selectedCompetition.id);
        return;
      }

      const res = await fetch('/api/admin/green-room/check-in', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({
          competitionId: selectedCompetition.id,
          participantIdentifier: identifier,
          checkInMethod: method,
          ...(options?.allowLateArrival ? { allowLateArrival: true } : {}),
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = String(data.error || 'Failed to check in contestant.');
        if (errMsg.includes('Not Reported Error') && !options?.allowLateArrival) {
          setLateArrivalPrompt({
            identifier,
            method,
            message: errMsg.replace(/^Not Reported Error:\s*/, ''),
          });
          return;
        }
        throw new Error(errMsg);
      }
      if (!data.assignment?.codeLetter) {
        throw new Error('Check-in completed without a verifiable Code Letter. Refresh the Green Room roster before continuing.');
      }

      const assignment = data.assignment as FirestoreGreenRoomAssignment;
      setSelectedAssignmentForSlip(assignment);
      setCodeReveal({
        assignment,
        isExisting: data.isExisting === true
      });
      setSearchQuery('');
      setSelectedManualRegistrationId('');
      await loadRoster(selectedCompetition.id);
    } catch (err: unknown) {
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Check-in failed.'
      });
    } finally {
      checkInInFlightRef.current = false;
      setIsCheckingIn(false);
    }
  };

  // Stage 1 checklist toggle: mark REPORTED, ABSENT, or reset back to PENDING
  const handleToggleReportStatus = async (
    registrationId: string,
    reportStatus: 'REPORTED' | 'ABSENT' | 'PENDING'
  ) => {
    if (!selectedCompetition || reportingRegistrationId) return;
    setReportingRegistrationId(registrationId);
    setFeedbackMessage(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/green-room/report', {
        method: 'PATCH',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({
          competitionId: selectedCompetition.id,
          registrationId,
          reportStatus,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to update reporting status.');
      await loadRoster(selectedCompetition.id);
    } catch (err: unknown) {
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not update reporting status.',
      });
    } finally {
      setReportingRegistrationId('');
    }
  };

  // Stage 1 -> Stage 2 or Stage 2 -> Stage 1
  const handleReportingStageAction = async (
    action: 'COMPLETE_REPORTING' | 'REOPEN_REPORTING',
    resetExistingCodes = false
  ) => {
    if (!selectedCompetition || isUpdatingPhase) return;
    setIsUpdatingPhase(true);
    setFeedbackMessage(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/green-room/reporting-status', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({
          competitionId: selectedCompetition.id,
          action,
          resetExistingCodes,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const errMsg = String(data.error || 'Failed to change reporting stage.');
        if (errMsg.includes('Confirmation Required') && !resetExistingCodes) {
          setReopenConfirmModalOpen(true);
          return;
        }
        throw new Error(errMsg);
      }
      setReopenConfirmModalOpen(false);
      if (data.phase) setPhase(data.phase as GreenRoomPhaseState);
      setFeedbackMessage({
        type: 'success',
        text: data.message || 'Reporting stage updated.',
      });
      await loadRoster(selectedCompetition.id);
    } catch (err: unknown) {
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to update reporting stage.',
      });
    } finally {
      setIsUpdatingPhase(false);
    }
  };

  // Stage 2 Batch Random Shuffle over strictly A..ReportedCount
  const handleBatchAllocateCodes = async () => {
    if (!selectedCompetition || isAllocatingBatch) return;
    setIsAllocatingBatch(true);
    setFeedbackMessage(null);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/green-room/allocate', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        }),
        body: JSON.stringify({ competitionId: selectedCompetition.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Batch Code Letter allocation failed.');
      setFeedbackMessage({
        type: 'success',
        text: data.message || 'Code Letters allocated successfully.',
      });
      await loadRoster(selectedCompetition.id);
    } catch (err: unknown) {
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Batch Code Letter allocation failed.',
      });
    } finally {
      setIsAllocatingBatch(false);
    }
  };

  // Status transition handler
  const handleUpdateStatus = async (registrationId: string, newStatus: GreenRoomContestantStatus) => {
    if (!selectedCompetition) return;
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/green-room/status', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({
          competitionId: selectedCompetition.id,
          registrationId,
          status: newStatus
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Status update failed.');
    } catch (err: unknown) {
      alert(`Could not update contestant status: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // Confirm the overall competition has finished. Contestant-level statuses stay independent.
  const handleCompleteCompetition = async () => {
    if (!selectedCompetition || isCompletingCompetition) return;
    setIsCompletingCompetition(true);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/green-room/complete-competition', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({ competitionId: selectedCompetition.id })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not complete this competition.');

      setCompleteCompetitionModalOpen(false);
      setFeedbackMessage({
        type: 'success',
        text: data.alreadyCompleted
          ? `${selectedCompetition.name} is already marked COMPLETED.`
          : `${selectedCompetition.name} marked COMPLETED. Schedule and competition status have been updated.`
      });
    } catch (err: unknown) {
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Competition completion failed.'
      });
    } finally {
      setIsCompletingCompetition(false);
    }
  };


  // Reopen an accidentally completed competition and restore its exact pre-completion schedule states.
  const handleReopenCompetition = async () => {
    if (!selectedCompetition || isReopeningCompetition) return;
    setIsReopeningCompetition(true);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/green-room/reopen-competition', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({ competitionId: selectedCompetition.id })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not reopen this competition.');

      setReopenCompetitionModalOpen(false);
      setFeedbackMessage({
        type: 'success',
        text: `${selectedCompetition.name} reopened. ${data.restoredSlots} schedule slot(s) restored to their previous status (${data.scheduleStatus}).`
      });
    } catch (err: unknown) {
      setFeedbackMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Competition reopen failed.'
      });
    } finally {
      setIsReopeningCompetition(false);
    }
  };

  // Reassignment handler
  const handleReassignSubmit = async () => {
    if (!selectedCompetition || !reassignTarget) return;
    setIsReassigning(true);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/green-room/reassign', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({
          competitionId: selectedCompetition.id,
          registrationId: reassignTarget.registrationId,
          newCodeLetter: newCodeInput.trim().toUpperCase(),
          reason: reassignReason.trim()
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Reassignment failed.');

      setReassignModalOpen(false);
      setReassignTarget(null);
      setNewCodeInput('');
      setReassignReason('');

      setFeedbackMessage({
        type: 'success',
        text: `Successfully reassigned to Code Letter ${data.assignment?.codeLetter}`
      });
    } catch (err: unknown) {
      alert(`Reassignment failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsReassigning(false);
    }
  };

  // Staff provisioning handler
  const handleProvisionStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsProvisioningStaff(true);
    try {
      const token = await getIdToken();
      const res = await fetch('/api/admin/green-room/provision-staff', {
        method: 'POST',
        headers: scopedHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        }),
        body: JSON.stringify({
          email: staffEmail.trim(),
          password: staffPassword,
          displayName: staffDisplayName.trim()
        })
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Staff provisioning failed.');

      alert(`Green Room Staff account provisioned successfully for ${staffEmail}!`);
      setProvisionStaffModalOpen(false);
      setStaffEmail('');
      setStaffDisplayName('');
      setStaffPassword('');
    } catch (err: unknown) {
      alert(`Error provisioning staff: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsProvisioningStaff(false);
    }
  };

  // Never display deleted or non-approved registrations in the Green Room lineup.
  const validRoster = useMemo(() => {
    if (registrationsSyncState === 'loading' && currentCompRegistrations.length === 0) {
      return [];
    }
    return roster.filter(item => registrationById.has(item.registrationId));
  }, [roster, registrationById, registrationsSyncState, currentCompRegistrations.length]);

  const effectiveLoadingRoster =
    loadingRoster || (registrationsSyncState === 'loading' && currentCompRegistrations.length === 0);

  // Stats & Two-Stage derived state
  const reportByRegId = useMemo(() => {
    const map = new Map<string, FirestoreGreenRoomReport>();
    reports.forEach(item => {
      if (registrationById.has(item.registrationId)) {
        map.set(item.registrationId, item);
      }
    });
    return map;
  }, [reports, registrationById]);

  const assignmentByRegId = useMemo(
    () => new Map(validRoster.map(item => [item.registrationId, item])),
    [validRoster]
  );

  const reportedEntries = useMemo(
    () =>
      currentCompRegistrations.filter(
        reg => reportByRegId.get(reg.id)?.reportStatus === 'REPORTED'
      ),
    [currentCompRegistrations, reportByRegId]
  );

  const pendingCodeReports = useMemo(
    () => reportedEntries.filter(reg => !assignmentByRegId.has(reg.id)),
    [reportedEntries, assignmentByRegId]
  );

  const totalEnrolled = currentCompRegistrations.length;
  const reportedCount = Math.max(reportedEntries.length, validRoster.length);
  const notReportedCount = Math.max(0, totalEnrolled - reportedEntries.length);
  const checkedInCount = validRoster.length;
  const awaitingCount =
    phase.reportingStatus === 'OPEN'
      ? notReportedCount
      : Math.max(0, reportedCount - checkedInCount);
  const onStageCount = validRoster.filter(r => r.status === 'ON_STAGE').length;
  const completedCount = validRoster.filter(r => r.status === 'COMPLETED').length;
  const codePoolRangeLabel =
    reportedCount > 0
      ? reportedCount === 1
        ? 'A'
        : `A–${indexToCodeLetter(reportedCount - 1)}`
      : '—';

  const filteredReportingRegs = useMemo(() => {
    const q = reportSearch.trim().toLowerCase();
    return currentCompRegistrations.filter(reg => {
      const isReported = reportByRegId.get(reg.id)?.reportStatus === 'REPORTED';
      if (reportFilter === 'REPORTED' && !isReported) return false;
      if (reportFilter === 'NOT_REPORTED' && isReported) return false;
      if (!q) return true;
      const snapshots = reg.groupMemberSnapshots || [];
      return [
        resolveRegistrationDisplayName(reg),
        reg.teamName,
        reg.teamCode,
        reg.chestNumber,
        reg.code,
        ...snapshots.flatMap(member => [member.name, member.bib]),
      ].some(value => String(value || '').toLowerCase().includes(q));
    });
  }, [currentCompRegistrations, reportByRegId, reportFilter, reportSearch]);

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    return validRoster.filter(item => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!q) return true;
      const fallbackReg = registrationById.get(item.registrationId);
      const snapshots = item.groupMemberSnapshots?.length
        ? item.groupMemberSnapshots
        : fallbackReg?.groupMemberSnapshots || [];
      return [
        item.codeLetter,
        item.participantName,
        item.teamName,
        item.teamCode,
        item.chestNumber,
        item.registrationCode,
        ...snapshots.flatMap(member => [member.name, member.bib])
      ].some(value => String(value || '').toLowerCase().includes(q));
    });
  }, [validRoster, statusFilter, rosterSearch, registrationById]);

  return (
    <AdminLayout>
      <div className="mx-auto w-full max-w-[1600px] space-y-5 sm:space-y-6">
        {/* Top Header & Competition Selector */}
        <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 lg:p-6 shadow-sm flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="w-12 h-12 shrink-0 rounded-xl bg-blue-50 text-[#2563EB] border border-blue-200 flex items-center justify-center font-bold">
              <DoorOpen className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-black text-[#111111]">Green Room Management</h1>
                <Badge variant="blue" size="sm">
                  Live Stage Desk
                </Badge>
              </div>
              <p className="text-xs text-[#526070] mt-0.5">
                Accreditation, camera QR check-in, anonymous Code Letter assignment, and stage lineup.
              </p>
            </div>
          </div>

          <div className="flex w-full flex-col sm:flex-row sm:items-end xl:w-auto gap-3">
            <div className="flex min-w-0 flex-1 flex-col text-left">
              <label htmlFor="comp-selector" className="text-[10px] uppercase font-bold text-[#526070] mb-1">
                Active Competition Desk:
              </label>
              <div ref={competitionPickerRef} className="relative w-full">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="comp-selector"
                    type="search"
                    role="combobox"
                    aria-label="Search and select active competition"
                    aria-expanded={competitionPickerOpen}
                    aria-controls="competition-search-results"
                    aria-autocomplete="list"
                    autoComplete="off"
                    value={competitionPickerOpen ? competitionSearch : (selectedCompetition ? `${selectedCompetition.code} - ${selectedCompetition.name}` : competitionSearch)}
                    onFocus={() => {
                      setCompetitionSearch('');
                      setCompetitionPickerOpen(true);
                    }}
                    onChange={(e) => {
                      setCompetitionSearch(e.target.value);
                      setCompetitionPickerOpen(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setCompetitionPickerOpen(false);
                        setCompetitionSearch('');
                        e.currentTarget.blur();
                      }
                      if (e.key === 'Enter' && filteredCompetitions.length === 1) {
                        setSelectedCompId(filteredCompetitions[0].id);
                        setCompetitionSearch('');
                        setCompetitionPickerOpen(false);
                        e.preventDefault();
                      }
                    }}
                    placeholder="Search by competition, code or category..."
                    className="w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm font-semibold text-slate-800 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                  />
                </div>
                {competitionPickerOpen && (
                  <div
                    id="competition-search-results"
                    role="listbox"
                    aria-label="Matching competitions"
                    className="absolute z-30 mt-2 max-h-72 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl"
                  >
                    {filteredCompetitions.length > 0 ? filteredCompetitions.map((comp) => (
                      <button
                        key={comp.id}
                        type="button"
                        role="option"
                        aria-selected={comp.id === effectiveCompId}
                        onClick={() => {
                          setSelectedCompId(comp.id);
                          setCompetitionSearch('');
                          setCompetitionPickerOpen(false);
                        }}
                        className={`flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-blue-50 focus:bg-blue-50 focus:outline-none ${comp.id === effectiveCompId ? 'bg-blue-50' : ''}`}
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-semibold text-slate-900">{comp.name}</span>
                          <span className="mt-0.5 block truncate text-xs text-slate-500">{comp.code} · {comp.categoryName} · {comp.stageName}</span>
                        </span>
                        {comp.id === effectiveCompId && <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />}
                      </button>
                    )) : (
                      <p className="px-3 py-5 text-center text-sm text-slate-500">No competitions match your search.</p>
                    )}
                    <div className="border-t border-slate-100 px-3 py-2 text-[10px] text-slate-400">
                      {filteredCompetitions.length} of {competitions.length} competitions
                    </div>
                  </div>
                )}
              </div>
            </div>

            {canProvisionStaff && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Plus className="w-3.5 h-3.5" />}
                onClick={() => setProvisionStaffModalOpen(true)}
                title="Provision Green Room Staff Account"
              >
                Add Staff
              </Button>
            )}
          </div>
        </div>

        {/* Selected Competition Metadata Bar */}
        {selectedCompetition && (
          <div className="bg-gradient-to-r from-blue-900 to-indigo-950 rounded-2xl p-4 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold px-2 py-0.5 bg-white/20 rounded backdrop-blur-xs">
                  {selectedCompetition.code}
                </span>
                <h2 className="text-base font-extrabold">{selectedCompetition.name}</h2>
                {selectedCompetition.scheduleStatus === 'LIVE' ? (
                  <Badge variant="error" size="sm" dot>LIVE</Badge>
                ) : selectedCompetition.scheduleStatus === 'COMPLETED' ? (
                  <Badge variant="success" size="sm" dot>COMPLETED</Badge>
                ) : (
                  <Badge variant="default" size="sm" dot>SCHEDULED</Badge>
                )}
              </div>
              <p className="text-xs text-blue-200 mt-1">
                Category: <strong>{selectedCompetition.categoryName}</strong> · Stage: <strong>{selectedCompetition.stageName}</strong> · Format: <strong>{selectedCompetition.type === 'SOLO' ? 'Individual' : 'Group'}</strong>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2.5 py-1 rounded-full bg-white/10 text-blue-100 font-medium">
                {selectedCompetition.type === 'GROUP' ? 'Group entries / team: Unlimited' : `Max ${selectedCompetition.maxEntriesPerTeam} entries / team`}
              </span>
              {selectedCompetition.scheduleStatus === 'COMPLETED' ? (
                <Button
                  variant="outline"
                  size="md"
                  leftIcon={<AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />}
                  onClick={() => setReopenCompetitionModalOpen(true)}
                  disabled={isReopeningCompetition}
                  style={{ color: '#92400E' }}
                  className="min-h-11 w-full sm:w-auto sm:shrink-0 border-2 border-amber-200 bg-amber-50 px-4 sm:px-5 text-sm font-extrabold shadow-md hover:bg-amber-100 focus-visible:ring-2 focus-visible:ring-white"
                >
                  <span className="text-sm font-extrabold" style={{ color: '#92400E' }}>Reopen Competition</span>
                </Button>
              ) : schedules.some(slot => slot.competitionId === selectedCompetition.id) && (
                <Button
                  variant="outline"
                  size="md"
                  leftIcon={<CheckCircle2 className="h-4 w-4 shrink-0 text-[#16356B]" />}
                  onClick={() => setCompleteCompetitionModalOpen(true)}
                  disabled={isCompletingCompetition}
                  style={{ color: '#16356B' }}
                  className="min-h-11 w-full sm:w-auto sm:shrink-0 border-2 border-white bg-white px-4 sm:px-5 text-sm font-extrabold shadow-md hover:bg-blue-50 focus-visible:ring-2 focus-visible:ring-white"
                >
                  <span className="text-sm font-extrabold" style={{ color: '#16356B' }}>Mark Competition Completed</span>
                </Button>
              )}
              {selectedCompetition.scheduleStatus !== 'COMPLETED' && !schedules.some(slot => slot.competitionId === selectedCompetition.id) && (
                <span className="text-[11px] text-blue-200">Add a schedule slot to enable completion confirmation</span>
              )}
            </div>
          </div>
        )}

        {/* Two-Stage Green Room Workflow Stepper */}
        {selectedCompetition && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <div
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${
                    phase.reportingStatus === 'OPEN'
                      ? 'border-blue-300 bg-blue-50 text-blue-900'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-black ${
                      phase.reportingStatus === 'OPEN'
                        ? 'bg-blue-600 text-white'
                        : 'bg-emerald-600 text-white'
                    }`}
                  >
                    {phase.reportingStatus === 'OPEN' ? '1' : '✓'}
                  </span>
                  <span>
                    Stage 1: Reporting{' '}
                    <span className="font-mono">
                      ({reportedCount}/{totalEnrolled})
                    </span>
                  </span>
                </div>

                <span className="text-slate-300 font-bold">→</span>

                <div
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold ${
                    phase.reportingStatus !== 'OPEN'
                      ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                      : 'border-slate-200 bg-slate-50 text-slate-500'
                  }`}
                >
                  <span
                    className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-black ${
                      phase.reportingStatus === 'CODES_ALLOCATED'
                        ? 'bg-emerald-600 text-white'
                        : phase.reportingStatus === 'REPORTING_CLOSED'
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-300 text-slate-700'
                    }`}
                  >
                    {phase.reportingStatus === 'CODES_ALLOCATED' ? '✓' : '2'}
                  </span>
                  <span>
                    Stage 2: Code Letters{' '}
                    {reportedCount > 0 ? `(Pool ${codePoolRangeLabel})` : '(Reported Only)'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {phase.reportingStatus === 'OPEN' ? (
                  <Button
                    variant="primary"
                    size="sm"
                    leftIcon={<Lock className="w-3.5 h-3.5" />}
                    disabled={reportedCount === 0 || isUpdatingPhase}
                    onClick={() => void handleReportingStageAction('COMPLETE_REPORTING')}
                  >
                    {isUpdatingPhase
                      ? 'Closing Reporting…'
                      : `Finish Reporting & Lock Pool (${reportedCount})`}
                  </Button>
                ) : (
                  <>
                    {pendingCodeReports.length > 0 && !phase.markingLocked && (
                      <Button
                        variant="primary"
                        size="sm"
                        leftIcon={<Shuffle className="w-3.5 h-3.5" />}
                        disabled={isAllocatingBatch}
                        onClick={() => void handleBatchAllocateCodes()}
                      >
                        {isAllocatingBatch
                          ? 'Shuffling Codes…'
                          : `Random Shuffle & Assign All (${codePoolRangeLabel})`}
                      </Button>
                    )}

                    {!phase.markingLocked ? (
                      <Button
                        variant="outline"
                        size="sm"
                        leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                        disabled={isUpdatingPhase}
                        onClick={() => void handleReportingStageAction('REOPEN_REPORTING', false)}
                      >
                        {isUpdatingPhase ? 'Reopening…' : 'Reopen Reporting'}
                      </Button>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] font-bold text-amber-800">
                        <Lock className="w-3.5 h-3.5" /> Judging Locked
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>

            <p className="text-[11px] text-[#526070]">
              {phase.reportingStatus === 'OPEN' ? (
                <>
                  <strong>Step 1 Active:</strong> Scan QR badges or tick reported contestants below first.
                  Once attendance is finalized, lock reporting so Code Letters are generated{' '}
                  <strong>strictly for arrived contestants ({codePoolRangeLabel}) with zero gaps</strong>.
                </>
              ) : pendingCodeReports.length > 0 ? (
                <>
                  <strong>Step 2 Ready:</strong> Reporting is locked at <strong>{reportedCount}</strong>{' '}
                  contestant(s) (Code Pool <strong>{codePoolRangeLabel}</strong>). Click{' '}
                  <strong>Random Shuffle &amp; Assign All</strong> for instant assignment, OR reveal codes
                  one-by-one using the <strong>Spin Wheel</strong>. Unreported late arrivals can still be
                  admitted with sequential codes before judging starts.
                </>
              ) : (
                <>
                  <strong>All Code Letters Assigned ({codePoolRangeLabel}):</strong> All{' '}
                  <strong>{reportedCount}</strong> reported contestants hold contiguous Code Letters with zero
                  gaps. Late arrivals before judge marking starts receive the next sequential Code Letter.
                </>
              )}
            </p>
          </div>
        )}

        {/* Metric Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3">
          <div className="bg-white p-4 rounded-xl border border-[#E1E7EF] shadow-xs">
            <span className="text-[10px] uppercase font-bold text-[#526070] block">Enrolled Total</span>
            <span className="text-2xl font-black text-[#111111] mt-1 block">{totalEnrolled}</span>
            <span className="text-[10px] text-[#526070]">Approved entries</span>
          </div>

          <div className="bg-white p-4 rounded-xl border border-[#E1E7EF] shadow-xs">
            <span className="text-[10px] uppercase font-bold text-indigo-600 block">Reported</span>
            <span className="text-2xl font-black text-indigo-700 mt-1 block">{reportedCount}</span>
            <span className="text-[10px] text-indigo-600">
              Code pool: {codePoolRangeLabel}
            </span>
          </div>

          <div className="bg-white p-4 rounded-xl border border-[#E1E7EF] shadow-xs">
            <span className="text-[10px] uppercase font-bold text-emerald-600 block">Codes Assigned</span>
            <span className="text-2xl font-black text-emerald-700 mt-1 block">{checkedInCount}</span>
            <span className="text-[10px] text-emerald-600">
              {awaitingCount > 0 ? `${awaitingCount} awaiting` : 'Gap-free lineup ready'}
            </span>
          </div>

          <div className="bg-white p-4 rounded-xl border border-[#E1E7EF] shadow-xs">
            <span className="text-[10px] uppercase font-bold text-blue-600 block">On Stage</span>
            <span className="text-2xl font-black text-blue-700 mt-1 block">{onStageCount}</span>
            <span className="text-[10px] text-blue-600">Performing right now</span>
          </div>

          <div className="bg-white p-4 rounded-xl border border-[#E1E7EF] shadow-xs col-span-2 md:col-span-1">
            <span className="text-[10px] uppercase font-bold text-purple-600 block">Completed</span>
            <span className="text-2xl font-black text-purple-700 mt-1 block">{completedCount}</span>
            <span className="text-[10px] text-purple-600">Performance sealed</span>
          </div>
        </div>

        {/* Feedback Alert */}
        {feedbackMessage && (
          <div
            role="alert"
            className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-bold animate-fade-in ${
              feedbackMessage.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {feedbackMessage.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              )}
              <span>{feedbackMessage.text}</span>
            </div>
            <button
              onClick={() => setFeedbackMessage(null)}
              className="text-xs opacity-60 hover:opacity-100"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Main Work Area: Left Scanner & Search, Right Roster Table */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 sm:gap-5 lg:gap-6">
          {/* Left Column: Scanner & Search (5 cols) */}
          <div className="min-w-0 xl:col-span-5 space-y-4 sm:space-y-5">
            {/* Camera QR Scanner */}
            <GreenRoomScanner
              onScanSuccess={(code) => void handlePerformCheckIn(code, 'QR_SCAN')}
              isProcessing={isCheckingIn}
              isPaused={isCheckingIn || Boolean(codeReveal)}
            />

            {/* Stage 2: Manual Search & Spin-Wheel / Late Arrival Lookup (Stage 1 uses the Checklist directly) */}
            {phase.reportingStatus === 'OPEN' ? (
              <div className="bg-blue-50/70 rounded-2xl border border-blue-200 p-4 text-xs text-blue-900 leading-5">
                <strong>Stage 1 Reporting:</strong> Scan contestant QR badges above or mark attendance directly in the <strong>Reporting Checklist</strong> on the right.
              </div>
            ) : (
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E1E7EF]">
                <div className="flex items-center gap-2">
                  <Search className="w-4 h-4 text-[#2563EB]" />
                  <h3 className="text-sm font-bold text-[#111111]">Manual Participant Lookup</h3>
                </div>
                <Badge variant="success" size="sm">Stage 2: Code</Badge>
              </div>

              <div className="space-y-3">
                <div className="relative">
                  <Input
                    label="Search Contestant or Group"
                    placeholder="Search by Name, Chest #, Member, or Team..."
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setSelectedManualRegistrationId('');
                    }}
                    disabled={isCheckingIn || Boolean(codeReveal)}
                  />

                  {/* Select a participant first, then confirm Check In. */}
                  {searchResults.length > 0 && !selectedManualRegistration && (
                    <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-[#CBD5E1] rounded-xl shadow-lg z-30 overflow-hidden divide-y divide-[#E1E7EF]">
                      {searchResults.map((reg) => {
                        const isAssigned = validRoster.some(r => r.registrationId === reg.id);
                        const isReported = reportByRegId.get(reg.id)?.reportStatus === 'REPORTED';
                        return (
                          <button
                            type="button"
                            key={reg.id}
                            disabled={isCheckingIn}
                            onClick={() => setSelectedManualRegistrationId(reg.id)}
                            className="w-full p-3 text-left hover:bg-blue-50 disabled:opacity-50 flex items-center justify-between gap-3 text-xs transition-colors"
                          >
                            <span className="min-w-0">
                              <span className="flex items-center gap-2">
                                <span className="font-bold text-[#111111]">{resolveRegistrationDisplayName(reg)}</span>
                                <span className="shrink-0 text-[10px] font-mono px-1.5 py-0.5 rounded bg-neutral-100 text-[#526070]">
                                  {reg.chestNumber || reg.code}
                                </span>
                              </span>
                              <span className="block text-[11px] text-[#526070] mt-0.5">{reg.teamName} ({reg.teamCode})</span>
                              {reg.type === 'GROUP' && reg.groupMemberSnapshots?.length ? (
                                <span className="block text-[11px] text-slate-600 mt-0.5 truncate">
                                  Members: {reg.groupMemberSnapshots.map(member => member.bib ? `${member.name} (${member.bib})` : member.name).join(', ')}
                                </span>
                              ) : null}
                            </span>

                            {isAssigned ? (
                              <span className="shrink-0 px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                Already Assigned
                              </span>
                            ) : isReported ? (
                              <span className="shrink-0 px-2 py-1 rounded-lg text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                Reported
                              </span>
                            ) : (
                              <span className="shrink-0 px-2 py-1 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                Late Arrival
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {selectedManualRegistration && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-blue-700">Selected Participant</p>
                        <p className="mt-1 break-words text-sm font-extrabold text-slate-900">{resolveRegistrationDisplayName(selectedManualRegistration)}</p>
                        <p className="mt-0.5 text-xs text-slate-600">
                          {selectedManualRegistration.teamName} ({selectedManualRegistration.teamCode})
                          {selectedManualRegistration.chestNumber ? ` · Chest #${selectedManualRegistration.chestNumber}` : ''}
                        </p>
                        {selectedManualRegistration.type === 'GROUP' && (
                          <GroupRosterDisplay
                            source={selectedManualRegistration}
                            participants={participants}
                            previewLimit={Infinity}
                            compact
                            className="mt-2.5"
                          />
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={isCheckingIn || Boolean(codeReveal)}
                        onClick={() => setSelectedManualRegistrationId('')}
                        className="shrink-0 rounded-lg border border-blue-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-50"
                      >
                        Change
                      </button>
                    </div>
                    {validRoster.some(item => item.registrationId === selectedManualRegistration.id) ? (
                      <p className="mt-2 text-[11px] font-semibold text-emerald-700">
                        Already checked in — the existing Code Letter will be shown without reassignment.
                      </p>
                    ) : reportByRegId.get(selectedManualRegistration.id)?.reportStatus !== 'REPORTED' ? (
                      <p className="mt-2 text-[11px] font-semibold text-amber-700">
                        Not marked Reported in Stage 1 — admitting will assign the next contiguous Code Letter (Option A).
                      </p>
                    ) : null}
                  </div>
                )}

                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  disabled={isCheckingIn || Boolean(codeReveal) || !selectedManualRegistration}
                  onClick={() => {
                    if (selectedManualRegistration) {
                      void handlePerformCheckIn(selectedManualRegistration.id, 'MANUAL_LOOKUP');
                    }
                  }}
                >
                  {isCheckingIn
                    ? 'Checking In…'
                    : selectedManualRegistration && validRoster.some(item => item.registrationId === selectedManualRegistration.id)
                      ? 'View Existing Code Letter'
                      : selectedManualRegistration && reportByRegId.get(selectedManualRegistration.id)?.reportStatus !== 'REPORTED'
                        ? 'Admit Late Arrival & Assign Next Code'
                        : 'Check In & Assign Random Code'}
                </Button>

                {searchQuery.trim() && searchResults.length === 0 && !selectedManualRegistration && (
                  <p className="text-xs text-amber-700" role="status">
                    No approved registrations match this competition. Verify competition selection, registration status and participant code.
                  </p>
                )}

                <p className="text-[11px] leading-5 text-[#526070]">
                  Stage 2 active: Spin the wheel for reported contestants (pool A–{reportedCount > 0 ? indexToCodeLetter(reportedCount - 1) : 'A'}) or use Batch Shuffle on the right.
                </p>
              </div>
            </div>
            )}
          </div>

          {/* Right Column: Stage 1 Reporting Checklist OR Stage 2 Roster Queue (7 cols) */}
          <div className="min-w-0 xl:col-span-7 space-y-4">
            {phase.reportingStatus === 'OPEN' ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-[#E1E7EF]">
                  <div>
                    <h3 className="text-base font-extrabold text-[#111111]">Stage 1: Contestant Reporting Checklist</h3>
                    <p className="text-xs text-[#526070] mt-0.5">
                      {reportedCount} Reported · {notReportedCount} Not Reported (out of {totalEnrolled} approved)
                    </p>
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
                    <div className="relative flex-1 sm:w-52">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        aria-label="Filter reporting list"
                        placeholder="Filter contestant or team..."
                        value={reportSearch}
                        onChange={(e) => setReportSearch(e.target.value)}
                        className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] py-2 pl-8 pr-2.5 text-xs font-medium text-[#111111] placeholder:text-slate-400 focus:bg-white focus:border-[#2563EB] focus:outline-none"
                      />
                    </div>
                    <select
                      aria-label="Filter report status"
                      value={reportFilter}
                      onChange={(e) => setReportFilter(e.target.value as 'ALL' | 'REPORTED' | 'NOT_REPORTED')}
                      className="px-3 py-2 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-xs font-semibold text-[#111111] focus:bg-white focus:border-[#2563EB] focus:outline-none"
                    >
                      <option value="ALL">All ({totalEnrolled})</option>
                      <option value="REPORTED">Reported ({reportedEntries.length})</option>
                      <option value="NOT_REPORTED">Not Reported ({notReportedCount})</option>
                    </select>
                  </div>
                </div>

                {effectiveLoadingRoster ? (
                  <div className="py-12 text-center text-xs text-[#526070]">
                    <div className="w-6 h-6 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Loading reporting roster...
                  </div>
                ) : filteredReportingRegs.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#526070] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1] mt-4">
                    <DoorOpen className="w-8 h-8 text-[#526070] mx-auto mb-2 opacity-50" />
                    <p className="font-bold text-[#111111]">No matching approved registrations</p>
                  </div>
                ) : (
                  <div className="mt-4 divide-y divide-[#E1E7EF] border border-[#E1E7EF] rounded-xl overflow-hidden">
                    {filteredReportingRegs.map((reg) => {
                      const rep = reportByRegId.get(reg.id);
                      const isReported = rep?.reportStatus === 'REPORTED';
                      const isBusy = reportingRegistrationId === reg.id;
                      return (
                        <div
                          key={reg.id}
                          className={`p-3 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                            isReported ? 'bg-emerald-50/40' : 'bg-white'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-xs sm:text-sm text-[#111111]">
                                {resolveRegistrationDisplayName(reg)}
                              </span>
                              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                                {reg.chestNumber ? `#${reg.chestNumber}` : reg.code}
                              </span>
                              {isReported ? (
                                <Badge variant="success" size="sm">Reported</Badge>
                              ) : (
                                <Badge variant="default" size="sm">Not Reported</Badge>
                              )}
                            </div>
                            <p className="text-[11px] text-[#526070] mt-0.5">
                              {reg.teamName} ({reg.teamCode})
                              {rep?.reportedAt && isReported
                                ? ` · Reported at ${new Date(rep.reportedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                                : ''}
                            </p>
                            {reg.type === 'GROUP' && (
                              <GroupRosterDisplay
                                source={reg}
                                participants={participants}
                                previewLimit={2}
                                compact
                                className="mt-1.5"
                              />
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isReported ? (
                              <Button
                                variant="primary"
                                size="sm"
                                disabled={isBusy}
                                leftIcon={<UserCheck className="w-3.5 h-3.5" />}
                                onClick={() => void handleToggleReportStatus(reg.id, 'REPORTED')}
                              >
                                {isBusy ? 'Saving…' : 'Mark Reported'}
                              </Button>
                            ) : (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={isBusy}
                                leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
                                onClick={() => void handleToggleReportStatus(reg.id, 'PENDING')}
                              >
                                {isBusy ? 'Saving…' : 'Undo'}
                              </Button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <>
                {/* Stage 2 Queue of Reported Contestants Still Awaiting Wheel Spin */}
                {pendingCodeReports.length > 0 && (
                  <div className="bg-indigo-50/70 rounded-2xl border border-indigo-200 p-4 sm:p-5 shadow-xs space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-indigo-600" />
                          <h3 className="text-sm font-extrabold text-indigo-950">
                            Reported — Ready for Code Letter ({pendingCodeReports.length} remaining)
                          </h3>
                        </div>
                        <p className="text-[11px] text-indigo-800 mt-0.5">
                          Spin the wheel one-by-one for individual reveal or click Random Shuffle to assign all {codePoolRangeLabel} at once.
                        </p>
                      </div>
                      {!phase.markingLocked && (
                        <Button
                          variant="primary"
                          size="sm"
                          leftIcon={<Shuffle className="w-3.5 h-3.5" />}
                          disabled={isAllocatingBatch}
                          onClick={() => void handleBatchAllocateCodes()}
                        >
                          {isAllocatingBatch ? 'Shuffling…' : `Shuffle All Remaining (${pendingCodeReports.length})`}
                        </Button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {pendingCodeReports.map((reg) => (
                        <div
                          key={reg.id}
                          className="rounded-xl border border-indigo-200 bg-white p-3 flex items-center justify-between gap-2.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-xs font-extrabold text-slate-900">
                              {resolveRegistrationDisplayName(reg)}
                            </p>
                            <p className="truncate text-[11px] text-slate-500">
                              {reg.teamCode} · {reg.chestNumber ? `#${reg.chestNumber}` : reg.code}
                            </p>
                          </div>
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={isCheckingIn || Boolean(codeReveal)}
                            leftIcon={<Sparkles className="w-3.5 h-3.5 text-indigo-600" />}
                            onClick={() => void handlePerformCheckIn(reg.id, 'MANUAL_LOOKUP')}
                          >
                            Spin Wheel
                          </Button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-sm">
                  {/* Table Header & Filters */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-[#E1E7EF]">
                    <div>
                      <h3 className="text-base font-extrabold text-[#111111]">
                        Stage Entry Lineup ({codePoolRangeLabel})
                      </h3>
                      <p className="text-xs text-[#526070] mt-0.5">
                        {validRoster.length} reported contestants with gap-free Code Letters
                      </p>
                    </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 w-full lg:w-auto">
                  <div className="relative flex-1 sm:w-56">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="search"
                      aria-label="Filter stage lineup"
                      placeholder="Filter by Code, Name, Member..."
                      value={rosterSearch}
                      onChange={(e) => setRosterSearch(e.target.value)}
                      className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] py-2 pl-8 pr-2.5 text-xs font-medium text-[#111111] placeholder:text-slate-400 focus:bg-white focus:border-[#2563EB] focus:outline-none"
                    />
                  </div>
                  <select
                    aria-label="Filter lineup status"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-3 py-2 bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg text-xs font-semibold text-[#111111] focus:bg-white focus:border-[#2563EB] focus:outline-none"
                  >
                    <option value="ALL">All Statuses</option>
                    <option value="CHECKED_IN">Waiting (Checked In)</option>
                    <option value="ON_STAGE">On Stage</option>
                    <option value="COMPLETED">Completed</option>
                    <option value="ABSENT">Absent / Disqualified</option>
                  </select>
                </div>
              </div>

              {/* Mobile roster cards */}
              {!effectiveLoadingRoster && filteredRoster.length > 0 && (
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 md:hidden">
                  {filteredRoster.map((item) => (
                    <article key={item.id} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white font-mono text-xl font-black shadow-sm">{item.codeLetter}</div>
                          <div className="min-w-0"><p className="truncate text-sm font-bold text-slate-900">{resolveAssignmentDisplayName(item)}</p><p className="truncate text-xs text-slate-500">{item.teamName} ({item.teamCode})</p></div>
                        </div>
                        <span className="shrink-0 rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-[10px] text-slate-600">#{item.codeIndex + 1}</span>
                      </div>
                      {item.type === 'GROUP' && (
                        <GroupRosterDisplay
                          source={item}
                          fallbackSource={registrationById.get(item.registrationId)}
                          participants={participants}
                          previewLimit={2}
                          compact
                        />
                      )}
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500"><span>{item.chestNumber ? `Chest #${item.chestNumber}` : item.registrationCode}</span><span>{new Date(item.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div>
                      <select value={item.status} onChange={(e) => handleUpdateStatus(item.registrationId, e.target.value as GreenRoomContestantStatus)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-100">
                        <option value="CHECKED_IN">Waiting (Checked In)</option><option value="ON_STAGE">On Stage</option><option value="COMPLETED">Completed</option><option value="ABSENT">Absent</option>
                      </select>
                      <div className="grid grid-cols-1 gap-2 min-[380px]:grid-cols-2">
                        <Button variant="outline" size="sm" className="w-full" leftIcon={<Printer className="h-3.5 w-3.5" />} onClick={() => { setSelectedAssignmentForSlip(item); setSlipModalOpen(true); }}>Print Code Slip</Button>
                        <Button variant="outline" size="sm" className="w-full" leftIcon={<Edit2 className="h-3.5 w-3.5" />} onClick={() => { setReassignTarget(item); setNewCodeInput(''); setReassignReason(''); setReassignModalOpen(true); }}>Reassign</Button>
                      </div>
                    </article>
                  ))}
                </div>
              )}

              {(effectiveLoadingRoster || filteredRoster.length === 0) && (
                <div className="mt-4 rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center md:hidden">
                  {effectiveLoadingRoster ? <><div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" /><p className="text-xs font-medium text-slate-500">Syncing Green Room queue…</p></> : <><DoorOpen className="mx-auto mb-2 h-8 w-8 text-slate-400" /><p className="text-sm font-semibold text-slate-800">No contestants found</p><p className="mt-1 text-xs text-slate-500">Check in an approved contestant to begin the lineup.</p></>}
                </div>
              )}

              {/* Contestants Table */}
              <div className="mt-4 hidden overflow-x-auto md:block">
                {effectiveLoadingRoster ? (
                  <div className="py-12 text-center text-xs text-[#526070]">
                    <div className="w-6 h-6 border-2 border-[#2563EB] border-t-transparent rounded-full animate-spin mx-auto mb-2" />
                    Synchronizing Green Room Queue...
                  </div>
                ) : filteredRoster.length === 0 ? (
                  <div className="py-12 text-center text-xs text-[#526070] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1]">
                    <DoorOpen className="w-8 h-8 text-[#526070] mx-auto mb-2 opacity-50" />
                    <p className="font-bold text-[#111111]">No contestants in green room yet</p>
                    <p className="text-[11px] mt-0.5">
                      Scan QR badges or use manual search on the left to check in contestants.
                    </p>
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E1E7EF] text-[10px] uppercase font-bold text-[#526070] tracking-wider">
                        <th className="py-2.5 px-3">Code</th>
                        <th className="py-2.5 px-3">Contestant / Team</th>
                        <th className="py-2.5 px-3">Time</th>
                        <th className="py-2.5 px-3">Stage Status</th>
                        <th className="py-2.5 px-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E1E7EF]">
                      {filteredRoster.map((item) => {
                        const statusColors: Record<GreenRoomContestantStatus, string> = {
                          CHECKED_IN: 'bg-emerald-50 text-emerald-700 border-emerald-200',
                          ON_STAGE: 'bg-blue-50 text-blue-700 border-blue-200 animate-pulse',
                          COMPLETED: 'bg-neutral-100 text-neutral-600 border-neutral-200',
                          ABSENT: 'bg-red-50 text-red-700 border-red-200'
                        };

                        return (
                          <tr key={item.id} className="hover:bg-neutral-50/70 transition-colors">
                            {/* Code Letter Badge */}
                            <td className="py-3 px-3">
                              <div className="flex items-center gap-2">
                                <div className="w-9 h-9 rounded-xl bg-[#2563EB] text-white flex items-center justify-center font-mono font-black text-lg shadow-xs">
                                  {item.codeLetter}
                                </div>
                                <span className="text-[10px] text-[#526070] font-semibold">
                                  #{item.codeIndex + 1}
                                </span>
                              </div>
                            </td>

                            {/* Contestant & Team */}
                            <td className="py-3 px-3">
                              <div className="font-extrabold text-[#111111]">{resolveAssignmentDisplayName(item)}</div>
                              <div className="text-[11px] text-[#526070] flex items-center gap-1.5 mt-0.5">
                                <span>{item.teamName} ({item.teamCode})</span>
                                <span>·</span>
                                <span className="font-mono text-[10px]">
                                  {item.chestNumber ? `#${item.chestNumber}` : item.registrationCode}
                                </span>
                              </div>
                              {item.type === 'GROUP' && (
                                <GroupRosterDisplay
                                  source={item}
                                  fallbackSource={registrationById.get(item.registrationId)}
                                  participants={participants}
                                  previewLimit={2}
                                  compact
                                  className="mt-1.5"
                                />
                              )}
                            </td>

                            {/* Check-In Timestamp */}
                            <td className="py-3 px-3 text-[#526070] font-mono text-[11px]">
                              {new Date(item.checkedInAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </td>

                            {/* Status Selector */}
                            <td className="py-3 px-3">
                              <select
                                value={item.status}
                                onChange={(e) => handleUpdateStatus(item.registrationId, e.target.value as GreenRoomContestantStatus)}
                                className={`text-[11px] font-bold px-2 py-1 rounded-lg border focus:outline-hidden ${statusColors[item.status]}`}
                              >
                                <option value="CHECKED_IN">Waiting (Checked In)</option>
                                <option value="ON_STAGE">On Stage</option>
                                <option value="COMPLETED">Completed</option>
                                <option value="ABSENT">Absent</option>
                              </select>
                            </td>

                            {/* Action Buttons */}
                            <td className="py-3 px-3 text-right">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedAssignmentForSlip(item);
                                    setSlipModalOpen(true);
                                  }}
                                  className="p-1.5 rounded-lg border border-[#E1E7EF] bg-white text-[#526070] hover:text-[#2563EB] hover:bg-blue-50 transition-colors"
                                  title="Print Anonymous Code Slip"
                                  aria-label="Print Anonymous Code Slip"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setReassignTarget(item);
                                    setNewCodeInput('');
                                    setReassignReason('');
                                    setReassignModalOpen(true);
                                  }}
                                  className="p-1.5 rounded-lg border border-[#E1E7EF] bg-white text-[#526070] hover:text-amber-600 hover:bg-amber-50 transition-colors"
                                  title="Reassign Code Letter"
                                  aria-label="Reassign Code Letter"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
              </>
            )}
          </div>
        </div>

        {/* Competition Completion Confirmation */}
        <Modal
          isOpen={completeCompetitionModalOpen}
          onClose={() => { if (!isCompletingCompetition) setCompleteCompetitionModalOpen(false); }}
          title="Confirm competition completion?"
          description={`Mark ${selectedCompetition?.name || 'this competition'} as completed? All of its schedule slots will be marked COMPLETED and this action will be recorded in the audit log.`}
          maxWidth="sm"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCompleteCompetitionModalOpen(false)}
                disabled={isCompletingCompetition}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => void handleCompleteCompetition()}
                disabled={isCompletingCompetition || !selectedCompetition}
              >
                {isCompletingCompetition ? 'Confirming…' : 'Confirm Completed'}
              </Button>
            </div>
          }
        >
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
            Use this after the competition has actually finished. The scheduled end time alone will not complete a competition.
          </div>
        </Modal>


        {/* Competition Reopen Confirmation */}
        <Modal
          isOpen={reopenCompetitionModalOpen}
          onClose={() => { if (!isReopeningCompetition) setReopenCompetitionModalOpen(false); }}
          title="Reopen this competition?"
          description={`Restore ${selectedCompetition?.name || 'this competition'} to the exact schedule status it had before it was marked COMPLETED. This reversal will also be recorded in the audit log.`}
          maxWidth="sm"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" size="sm" onClick={() => setReopenCompetitionModalOpen(false)} disabled={isReopeningCompetition}>
                Cancel
              </Button>
              <Button variant="primary" size="sm" leftIcon={<AlertTriangle className="h-3.5 w-3.5" />} onClick={() => void handleReopenCompetition()} disabled={isReopeningCompetition || !selectedCompetition}>
                {isReopeningCompetition ? 'Reopening…' : 'Confirm Reopen'}
              </Button>
            </div>
          }
        >
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
            Only use this to correct an accidental completion. Each schedule slot will return to its previous SCHEDULED or LIVE status. The change is logged and the original completion audit entry is marked as reversed.
          </div>
        </Modal>

        {/* Rolling reveal of the server-assigned anonymous Code Letter */}
        <GreenRoomCodeReveal
          isOpen={Boolean(codeReveal)}
          assignment={codeReveal?.assignment || null}
          isExisting={codeReveal?.isExisting ?? false}
          onClose={() => setCodeReveal(null)}
          onPrint={() => {
            if (!selectedAssignmentForSlip) return;
            setCodeReveal(null);
            setSlipModalOpen(true);
          }}
        />

        {/* Modal 1: Code Slip Modal */}
        <GreenRoomCodeSlip
          isOpen={slipModalOpen}
          onClose={() => setSlipModalOpen(false)}
          assignment={selectedAssignmentForSlip}
        />

        {/* Modal 2: Reassignment Modal */}
        <Modal
          isOpen={reassignModalOpen}
          onClose={() => setReassignModalOpen(false)}
          title={`Reassign Code Letter (${reassignTarget?.participantName})`}
          description={`Current Code Letter: ${reassignTarget?.codeLetter}. Enter new unoccupied Code Letter and audit reason.`}
          maxWidth="sm"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button variant="outline" size="sm" onClick={() => setReassignModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={isReassigning || !newCodeInput.trim() || reassignReason.trim().length < 5}
                onClick={handleReassignSubmit}
              >
                {isReassigning ? 'Reassigning...' : 'Confirm Reassignment'}
              </Button>
            </div>
          }
        >
          <div className="space-y-4 py-2">
            <Input
              label="New Code Letter (A-Z, AA-ZZ)"
              placeholder="e.g. E"
              value={newCodeInput}
              onChange={(e) => setNewCodeInput(e.target.value.toUpperCase())}
              maxLength={2}
            />

            <div>
              <label className="text-xs font-bold text-[#111111] block mb-1">
                Mandatory Reason for Reassignment:
              </label>
              <textarea
                value={reassignReason}
                onChange={(e) => setReassignReason(e.target.value)}
                placeholder="Explain why this code is being changed (e.g. Misplaced slip, Stage manager request, Entry swap)..."
                rows={3}
                className="w-full px-3 py-2 bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl text-xs text-[#111111] focus:outline-hidden focus:ring-2 focus:ring-[#2563EB]"
              />
              <span className="text-[10px] text-[#526070] mt-0.5 block">
                Minimum 5 characters. This action is permanently logged to the audit trail.
              </span>
            </div>
          </div>
        </Modal>

        {/* Modal 3: Chief Admin Staff Provisioning Modal */}
        <Modal
          isOpen={provisionStaffModalOpen}
          onClose={() => setProvisionStaffModalOpen(false)}
          title="Provision Green Room Staff Account"
          description="Create a scoped GREEN_ROOM_STAFF credential restricted strictly to Green Room operations."
          maxWidth="sm"
          footer={
            <div className="flex items-center justify-end gap-2 w-full">
              <Button variant="outline" size="sm" onClick={() => setProvisionStaffModalOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={isProvisioningStaff || !staffEmail.trim() || !staffPassword || !staffDisplayName.trim()}
                onClick={handleProvisionStaff}
              >
                {isProvisioningStaff ? 'Provisioning...' : 'Provision Staff'}
              </Button>
            </div>
          }
        >
          <form onSubmit={handleProvisionStaff} className="space-y-3 py-2">
            <Input
              label="Staff Display Name"
              placeholder="e.g. Backstage Coordinator 1"
              value={staffDisplayName}
              onChange={(e) => setStaffDisplayName(e.target.value)}
              required
            />
            <Input
              label="Staff Email Address"
              type="email"
              placeholder="greenroom@sahithyolsav.com"
              value={staffEmail}
              onChange={(e) => setStaffEmail(e.target.value)}
              required
            />
            <Input
              label="Temporary Password"
              type="password"
              placeholder="Minimum 8 characters"
              value={staffPassword}
              onChange={(e) => setStaffPassword(e.target.value)}
              required
            />
            <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-[11px] text-blue-900 leading-tight">
              <strong>Role Scoping:</strong> This account receives the <code>GREEN_ROOM_STAFF</code> custom claim. They have access to QR scanning and code assignment, but are strictly prohibited from editing results, reading judge scorecards, or managing admin settings.
            </div>
            </form>
        </Modal>

        {/* Modal 4: Reopen Reporting Confirmation */}
        <Modal
          isOpen={reopenConfirmModalOpen}
          onClose={() => { if (!isUpdatingPhase) setReopenConfirmModalOpen(false); }}
          title="Reopen Stage 1 Reporting?"
          description="Some reported contestants already have Code Letters assigned. Reopening Stage 1 Reporting will clear those un-judged Code Letters so you can modify attendance and re-allocate a gap-free pool."
          maxWidth="sm"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setReopenConfirmModalOpen(false)}
                disabled={isUpdatingPhase}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => void handleReportingStageAction('REOPEN_REPORTING', true)}
                disabled={isUpdatingPhase}
              >
                {isUpdatingPhase ? 'Resetting…' : 'Clear Codes & Reopen'}
              </Button>
            </div>
          }
        >
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-900">
            Judging has not started yet, so clearing un-judged Code Letters is safe. All Stage 1 reported checkmarks will be kept.
          </div>
        </Modal>

        {/* Modal 5: Late Arrival Option A Confirmation */}
        <Modal
          isOpen={Boolean(lateArrivalPrompt)}
          onClose={() => { if (!isCheckingIn) setLateArrivalPrompt(null); }}
          title="Admit Late Arrival (Option A)?"
          description={lateArrivalPrompt?.message || 'Contestant was not marked Reported before Stage 1 closed.'}
          maxWidth="sm"
          footer={
            <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setLateArrivalPrompt(null)}
                disabled={isCheckingIn}
              >
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Clock className="h-3.5 w-3.5" />}
                disabled={isCheckingIn}
                onClick={() => {
                  if (!lateArrivalPrompt) return;
                  const target = lateArrivalPrompt;
                  setLateArrivalPrompt(null);
                  void handlePerformCheckIn(target.identifier, target.method, { allowLateArrival: true });
                }}
              >
                Admit &amp; Assign Next Code ({indexToCodeLetter(reportedCount)})
              </Button>
            </div>
          }
        >
          <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs leading-5 text-blue-900">
            Existing printed Code Slips (<strong>{codePoolRangeLabel}</strong>) remain unchanged. This late arrival will receive the next contiguous Code Letter (<strong>{indexToCodeLetter(reportedCount)}</strong>) with zero gaps.
          </div>
        </Modal>
      </div>
    </AdminLayout>
  );
}