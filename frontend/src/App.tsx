import React, { useEffect, useState } from 'react';
import {
  CalendarCheck2,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Package,
  RotateCcw,
  Shield,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import {
  BookingStatus,
  ChatAction,
  ChatMessage,
  ChatSessionType,
  DealerDatabase,
  NavSection,
  PartActionType,
  ROLE_LABELS,
  RepairCategoryId,
  ServiceType,
  StockMovementType,
  TaskStatus,
  UserRole,
} from './types/dealer';
import {
  adjustPartStock,
  appendChatMessage,
  assignTechnicianTask,
  checkInBooking,
  completeServiceRecord,
  createBooking,
  createChatSession,
  createCustomer,
  createPart,
  createVehicle,
  deleteChatSession,
  loadDatabase,
  recordInspection,
  recordTaskPartUsage,
  resetDatabase,
  reviewRepairPlan,
  saveDatabase,
  transitionBookingStatus,
  updateChatMessageAction,
  updateTaskExecution,
} from './services/dealerStore';
import { DashboardView } from './components/DashboardView';
import { BookingsView } from './components/BookingsView';
import { CustomersVehiclesView } from './components/CustomersVehiclesView';
import { WorkshopView } from './components/WorkshopView';
import { InventoryView } from './components/InventoryView';
import { AssistantView } from './components/AssistantView';
import { AdminPortalView } from './components/AdminPortalView';
import { LoginPage } from './components/LoginPage';
import { ProtectedRoute, useAuth } from './context/AuthContext';
import { apiRequest } from './services/apiClient';
import { BackendServiceType, fetchDealerWorkspace } from './services/workspaceSync';
import { createSeedDatabase } from './data/seedData';
import { Modal } from './components/ui/Modal';
import { ConfirmDialog } from './components/ui/ConfirmDialog';

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  requiredAny?: string[];
}> = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'bookings', label: 'Bookings', icon: CalendarCheck2, requiredAny: ['booking.view'] },
  { id: 'customers', label: 'Customers & Vehicles', icon: Users, requiredAny: ['customer.view', 'vehicle.view'] },
  { id: 'workshop', label: 'Workshop & Inspections', icon: Wrench, requiredAny: ['workshop.view'] },
  { id: 'inventory', label: 'Parts & Inventory', icon: Package, requiredAny: ['inventory.view'] },
  { id: 'assistant', label: 'AI Assistant', icon: MessageSquare, requiredAny: ['assistant.use'] },
  { id: 'admin', label: 'Administration', icon: Shield, requiredAny: ['users.view', 'roles.view', 'branches.view', 'audit_logs.view'] },
];

export default function App() {
  const { user, loading: authLoading, logout, hasAnyPermission } = useAuth();
  const [db, setDb] = useState<DealerDatabase>(() => createSeedDatabase());
  const [serviceTypes, setServiceTypes] = useState<BackendServiceType[]>([]);
  const rawRoleCode = user?.roles[0]?.code ?? 'SERVICE_DESK';
  const role: UserRole = (['ADMIN', 'SERVICE_DESK', 'SERVICE_MANAGER', 'INVENTORY_MANAGER', 'TECHNICIAN', 'CUSTOMER'].includes(rawRoleCode)
    ? rawRoleCode
    : 'SERVICE_DESK') as UserRole;
  const [section, setSection] = useState<NavSection>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [selectedTechnicianId, setSelectedTechnicianId] = useState<string>('');
  const [selectedServiceRecordId, setSelectedServiceRecordId] = useState<string | null>(null);
  const [activeChatSessionId, setActiveChatSessionId] = useState<string>('');

  // Shared modal triggers
  const [newBookingOpen, setNewBookingOpen] = useState(false);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);

  // Check-In modal state (F07)
  const [checkInBookingId, setCheckInBookingId] = useState<string | null>(null);
  const [checkInOdo, setCheckInOdo] = useState(0);
  const [checkInConcern, setCheckInConcern] = useState('');
  const [checkInNotes, setCheckInNotes] = useState('');
  const [checkInError, setCheckInError] = useState<string | null>(null);

  // Lightweight inline toast
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const syncWorkspace = async () => {
    const ws = await fetchDealerWorkspace();
    if (ws?.db) {
      setServiceTypes(ws.serviceTypes);
      setDb((prev) => ({
        ...ws.db,
        chatSessions: prev.chatSessions,
        chatMessages: prev.chatMessages,
      }));
    }
  };

  useEffect(() => {
    if (!user) return;
    void syncWorkspace();
  }, [user?.id, user?.branchId]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const showToast = (message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
  };

  const openCheckInModal = (bookingId: string) => {
    const bk = db.bookings.find((b) => b.id === bookingId);
    const veh = bk ? db.vehicles.find((v) => v.id === bk.vehicleId) : undefined;
    setCheckInBookingId(bookingId);
    setCheckInOdo(veh?.odometerKm ?? 0);
    setCheckInConcern(bk?.requestedServiceSummary ?? '');
    setCheckInNotes('');
    setCheckInError(null);
  };

  const handleCheckInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInBookingId) return;
    const bookingId = checkInBookingId;
    const bk = db.bookings.find((b) => b.id === bookingId);
    const res = checkInBooking(db, {
      bookingId,
      odometerKm: checkInOdo,
      reportedConcern: checkInConcern,
      initialNotes: checkInNotes,
    });
    if (!res.ok || !res.data) {
      setCheckInError(res.error ?? 'Failed to check in vehicle.');
      return;
    }
    setDb(res.data.db);
    setCheckInBookingId(null);
    setSelectedServiceRecordId(res.data.serviceRecord.id);
    setSection('workshop');
    void apiRequest('/api/workshop/services/check-in', {
      method: 'POST',
      body: JSON.stringify({
        booking_id: bookingId,
        service_type: bk?.serviceType ?? 'GENERAL',
        odometer: checkInOdo,
        concern: checkInConcern,
        initial_notes: checkInNotes,
      }),
    }).then((apiRes) => {
      if (!apiRes.ok) {
        showToast(apiRes.error ?? 'Backend check-in failed.', 'error');
      } else {
        showToast('Vehicle checked in and saved to database.');
      }
      void syncWorkspace();
    });
  };

  const handleCreateBooking = (input: {
    customerId: string;
    vehicleId: string;
    serviceType: ServiceType;
    startDate: string;
    durationDays: number;
    requestedServiceSummary: string;
    source: 'STAFF' | 'AI_ASSISTANT';
  }) => {
    const res = createBooking(db, input);
    if (!res.ok || !res.data) {
      return { ok: false, error: res.error, suggestedStartDate: res.suggestedStartDate };
    }
    setDb(res.data.db);
    const matchedType = serviceTypes.find((st) =>
      input.serviceType === 'GENERAL' ? st.category === 'SERVICE' : st.category === 'REPAIR',
    );
    if (matchedType) {
      void apiRequest('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          customer_id: input.customerId,
          vehicle_id: input.vehicleId,
          service_type_id: matchedType.id,
          booking_date: `${input.startDate}T10:00:00`,
          customer_concern: input.requestedServiceSummary,
          duration_days: input.durationDays,
          source: input.source,
        }),
      }).then((apiRes) => {
        if (!apiRes.ok) {
          showToast(apiRes.error ?? 'Backend booking failed.', 'error');
        } else {
          showToast(`Booking ${res.data!.booking.bookingNumber} saved to database.`);
        }
        void syncWorkspace();
      });
    } else {
      showToast(`Booking ${res.data.booking.bookingNumber} confirmed.`);
    }
    return { ok: true };
  };

  const handleTransitionStatus = (bookingId: string, nextStatus: BookingStatus) => {
    const res = transitionBookingStatus(db, bookingId, nextStatus);
    if (!res.ok || !res.data) {
      showToast(res.error ?? 'Status transition rejected.', 'error');
      return;
    }
    setDb(res.data.db);
    if (nextStatus === 'CANCELLED') {
      void apiRequest(`/api/bookings/${bookingId}/cancel`, { method: 'POST' }).then((apiRes) => {
        if (!apiRes.ok) showToast(apiRes.error ?? 'Failed to cancel booking.', 'error');
        void syncWorkspace();
      });
    }
    showToast(`Booking ${res.data.booking.bookingNumber} updated to ${nextStatus.replace('_', ' ')}.`);
  };

  const handleCreateCustomer = (input: { fullName: string; phone: string; email: string; address: string }) => {
    const res = createCustomer(db, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    void apiRequest('/api/dealer/customers', {
      method: 'POST',
      body: JSON.stringify(input),
    }).then((apiRes) => {
      if (!apiRes.ok) {
        showToast(apiRes.error ?? 'Failed to save customer to backend.', 'error');
      } else {
        showToast(`Customer ${res.data!.customer.fullName} saved.`);
      }
      void syncWorkspace();
    });
    return { ok: true, customerId: res.data.customer.id };
  };

  const handleCreateVehicle = (input: {
    customerId: string;
    modelId: string;
    registrationNumber: string;
    vin: string;
    year: number;
    color: string;
    odometerKm: number;
  }) => {
    const res = createVehicle(db, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    void apiRequest('/api/dealer/vehicles', {
      method: 'POST',
      body: JSON.stringify(input),
    }).then((apiRes) => {
      if (!apiRes.ok) {
        showToast(apiRes.error ?? 'Failed to save vehicle to backend.', 'error');
      } else {
        showToast(`Vehicle ${res.data!.vehicle.registrationNumber} saved.`);
      }
      void syncWorkspace();
    });
    return { ok: true, vehicleId: res.data.vehicle.id };
  };

  const handleRecordInspection = (input: {
    serviceRecordId: string;
    issueDescription: string;
    inspectionNotes: string;
    repairCategoryId: RepairCategoryId;
    estimatedDays: number;
    recommendedPartIds: string[];
    recordedBy: string;
  }) => {
    const res = recordInspection(db, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    void apiRequest(`/api/workshop/services/${input.serviceRecordId}/inspections`, {
      method: 'POST',
      body: JSON.stringify({
        physicalFindings: input.issueDescription,
        diagnosticObservations: input.inspectionNotes,
        repairCategoryId: input.repairCategoryId,
        estimatedDays: input.estimatedDays,
        recommendedPartIds: input.recommendedPartIds,
      }),
    }).then((apiRes) => {
      if (!apiRes.ok) showToast(apiRes.error ?? 'Failed to save inspection.', 'error');
      else showToast('Inspection saved and submitted for Service Manager approval.');
      void syncWorkspace();
    });
    return { ok: true };
  };

  const handleReviewRepairPlan = (input: {
    serviceRecordId: string;
    decision: 'APPROVE' | 'REJECT';
    durationDays: number;
    partIds: string[];
    notes: string;
  }) => {
    const res = reviewRepairPlan(db, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    void apiRequest(`/api/workshop/services/${input.serviceRecordId}/repair-plan/review`, {
      method: 'POST',
      body: JSON.stringify({ decision: input.decision, customer_approved: true }),
    }).then((apiRes) => {
      if (!apiRes.ok) showToast(apiRes.error ?? 'Failed to review repair plan.', 'error');
      else {
        showToast(
          input.decision === 'APPROVE'
            ? 'Repair plan approved and slot allocation updated.'
            : 'Repair plan rejected.',
        );
      }
      void syncWorkspace();
    });
    return { ok: true };
  };

  const handleAssignTechnician = (input: { serviceRecordId: string; technicianId?: string; title?: string }) => {
    const res = assignTechnicianTask(db, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    const tech = res.data.db.technicians.find((t) => t.id === res.data!.task.technicianId);
    void apiRequest(`/api/workshop/services/${input.serviceRecordId}/assign`, {
      method: 'POST',
      body: JSON.stringify({
        technician_user_id: res.data.task.technicianId,
        title: res.data.task.title,
        required_skill: res.data.task.skillRequired,
      }),
    }).then((apiRes) => {
      if (!apiRes.ok) showToast(apiRes.error ?? 'Failed to assign task.', 'error');
      else showToast(`Task assigned to ${tech?.name ?? 'technician'}.`);
      void syncWorkspace();
    });
    return { ok: true };
  };

  const handleUpdateTask = (input: { taskId: string; status?: TaskStatus; workNotes: string }) => {
    const res = updateTaskExecution(db, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    void apiRequest(`/api/workshop/tasks/${input.taskId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: input.status, work_notes: input.workNotes }),
    }).then((apiRes) => {
      if (!apiRes.ok) showToast(apiRes.error ?? 'Failed to update task.', 'error');
      else showToast('Task updated.');
      void syncWorkspace();
    });
    return { ok: true };
  };

  const handleRecordPartUsage = (input: {
    taskId: string;
    partId: string;
    actionType: PartActionType;
    quantity: number;
    notes: string;
  }) => {
    const res = recordTaskPartUsage(db, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    void apiRequest(`/api/workshop/tasks/${input.taskId}/parts-consume`, {
      method: 'POST',
      body: JSON.stringify({
        part_id: input.partId,
        quantity: input.quantity,
        action_type: input.actionType,
        idempotency_key: `ui-${input.taskId}-${input.partId}-${Date.now()}`,
      }),
    }).then((apiRes) => {
      if (!apiRes.ok) showToast(apiRes.error ?? 'Failed to record parts usage.', 'error');
      else {
        showToast(
          input.actionType === 'REPLACED'
            ? 'Part logged as REPLACED. Stock deducted and movement recorded.'
            : 'Part logged as REPAIRED. No stock deducted.',
        );
      }
      void syncWorkspace();
    });
    return { ok: true };
  };

  const handleCompleteService = (serviceRecordId: string, workSummary: string) => {
    const res = completeServiceRecord(db, serviceRecordId, workSummary);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    void apiRequest(`/api/workshop/services/${serviceRecordId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ work_summary: workSummary }),
    }).then((apiRes) => {
      if (!apiRes.ok) showToast(apiRes.error ?? 'Failed to complete service.', 'error');
      else showToast('Service completed and added to vehicle history.');
      void syncWorkspace();
    });
    return { ok: true };
  };

  const handleCreatePart = (input: {
    partNumber: string;
    name: string;
    category: RepairCategoryId | 'general_service';
    compatibleModelIds: string[];
    quantityAvailable: number;
    reorderThreshold: number;
    unitPrice: number;
    actorRole: string;
  }) => {
    const res = createPart(db, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    void apiRequest('/api/inventory/parts', {
      method: 'POST',
      body: JSON.stringify({
        part_number: input.partNumber,
        name: input.name,
        category: input.category,
        compatible_models: input.compatibleModelIds,
        on_hand_qty: input.quantityAvailable,
        reorder_level: input.reorderThreshold,
        unit_price: input.unitPrice,
      }),
    }).then((apiRes) => {
      if (!apiRes.ok) showToast(apiRes.error ?? 'Failed to add part.', 'error');
      else showToast(`Part ${res.data!.part.partNumber} added to catalogue.`);
      void syncWorkspace();
    });
    return { ok: true };
  };

  const handleAdjustStock = (input: {
    partId: string;
    movementType: Exclude<StockMovementType, 'SERVICE_DEDUCTION'>;
    quantityDelta: number;
    reason: string;
    actorRole: string;
  }) => {
    const res = adjustPartStock(db, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error };
    setDb(res.data.db);
    void apiRequest(`/api/inventory/parts/${input.partId}/stock`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity_delta: input.quantityDelta, reason: input.reason }),
    }).then((apiRes) => {
      if (!apiRes.ok) showToast(apiRes.error ?? 'Failed to adjust stock.', 'error');
      else showToast('Stock updated and movement logged.');
      void syncWorkspace();
    });
    return { ok: true };
  };

  const handleCreateChatSession = (
    title: string,
    sessionType: ChatSessionType,
    relatedServiceRecordId?: string,
  ): string => {
    const res = createChatSession(db, { title, sessionType, relatedServiceRecordId });
    setDb(res.db);
    setActiveChatSessionId(res.session.id);
    return res.session.id;
  };

  const handleOpenAssistantWithContext = (sessionType: ChatSessionType, serviceRecordId?: string) => {
    if (serviceRecordId) {
      const existing = db.chatSessions.find(
        (s) => s.sessionType === 'SERVICE_ASSISTANCE' && s.relatedServiceRecordId === serviceRecordId,
      );
      if (existing) {
        setActiveChatSessionId(existing.id);
        setSection('assistant');
        return;
      }
      const sr = db.serviceRecords.find((s) => s.id === serviceRecordId);
      const veh = sr ? db.vehicles.find((v) => v.id === sr.vehicleId) : undefined;
      handleCreateChatSession(
        `${veh?.registrationNumber ?? 'Vehicle'} Advisory`,
        'SERVICE_ASSISTANCE',
        serviceRecordId,
      );
      setSection('assistant');
      return;
    }

    const existingBooking = db.chatSessions.find((s) => s.sessionType === 'BOOKING');
    if (existingBooking) {
      setActiveChatSessionId(existingBooking.id);
    } else {
      handleCreateChatSession('Booking Assistant Chat', 'BOOKING');
    }
    setSection('assistant');
  };

  const handleAppendMessage = (msg: Omit<ChatMessage, 'id' | 'createdAt'>): ChatMessage => {
    let createdMsg!: ChatMessage;
    setDb((prev) => {
      const res = appendChatMessage(prev, msg);
      createdMsg = res.message;
      return res.db;
    });
    return createdMsg;
  };

  const handleExecuteChatAction = (messageId: string, action: ChatAction, decision: 'APPROVE' | 'REJECT') => {
    if (decision === 'REJECT') {
      setDb((prev) =>
        updateChatMessageAction(prev, messageId, {
          status: 'REJECTED',
          resultMessage: 'Dismissed by user — no record or capacity changed.',
        }),
      );
      showToast('Proposed action dismissed.');
      return;
    }

    if (action.actionType === 'CREATE_BOOKING' && action.bookingPayload) {
      const bp = action.bookingPayload;
      const res = createBooking(db, {
        customerId: bp.customerId,
        vehicleId: bp.vehicleId,
        serviceType: bp.serviceType,
        startDate: bp.startDate,
        durationDays: bp.durationDays,
        requestedServiceSummary: bp.summary,
        source: 'AI_ASSISTANT',
      });
      if (!res.ok || !res.data) {
        setDb((prev) =>
          updateChatMessageAction(prev, messageId, {
            status: 'FAILED',
            resultMessage: res.error ?? 'Failed to reserve capacity.',
          }),
        );
        showToast(res.error ?? 'Booking failed.', 'error');
        return;
      }
      const nextDb = updateChatMessageAction(res.data.db, messageId, {
        status: 'EXECUTED',
        resultMessage: `Confirmed booking ${res.data.booking.bookingNumber} for ${bp.startDate} (${bp.durationDays}d).`,
      });
      setDb(nextDb);
      showToast(`Booking ${res.data.booking.bookingNumber} confirmed via assistant.`);
      return;
    }

    if (action.actionType === 'APPLY_REPAIR_PLAN' && action.planPayload) {
      const pp = action.planPayload;
      const res = reviewRepairPlan(db, {
        serviceRecordId: pp.serviceRecordId,
        decision: 'APPROVE',
        durationDays: pp.estimatedDays,
        partIds: pp.partIds,
        notes: `Approved from AI advisory recommendation: ${pp.rationale}`,
      });
      if (!res.ok || !res.data) {
        setDb((prev) =>
          updateChatMessageAction(prev, messageId, {
            status: 'FAILED',
            resultMessage: res.error ?? 'Could not apply repair plan.',
          }),
        );
        showToast(res.error ?? 'Plan update failed.', 'error');
        return;
      }
      const nextDb = updateChatMessageAction(res.data.db, messageId, {
        status: 'EXECUTED',
        resultMessage: `Repair plan approved (${pp.categoryName}, ${pp.estimatedDays}d). Ready for technician assignment.`,
      });
      setDb(nextDb);
      showToast('Repair plan approved from advisory chat.');
    }
  };

  const renderPrimaryHeaderAction = () => {
    if (section === 'customers') {
      if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f3f5f7] flex items-center justify-center text-sm text-slate-600">
        Verifying authenticated session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
        <button
          type="button"
          onClick={() => setAddCustomerOpen(true)}
          className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors whitespace-nowrap shrink-0"
        >
          Add Customer
        </button>
      );
    }
    if (section === 'inventory') {
      if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f3f5f7] flex items-center justify-center text-sm text-slate-600">
        Verifying authenticated session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
        <button
          type="button"
          onClick={() => setStockModalOpen(true)}
          className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors whitespace-nowrap shrink-0"
        >
          Adjust Stock
        </button>
      );
    }
    if (section === 'assistant') {
      if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f3f5f7] flex items-center justify-center text-sm text-slate-600">
        Verifying authenticated session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
        <button
          type="button"
          onClick={() => handleCreateChatSession('New Booking Chat', 'BOOKING')}
          className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors whitespace-nowrap shrink-0"
        >
          New Chat
        </button>
      );
    }
    if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f3f5f7] flex items-center justify-center text-sm text-slate-600">
        Verifying authenticated session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
      <button
        type="button"
        onClick={() => {
          setSection('bookings');
          setNewBookingOpen(true);
        }}
        className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891] transition-colors whitespace-nowrap shrink-0"
      >
        New Booking
      </button>
    );
  };

  const visibleNavItems = NAV_ITEMS.filter((item) => !item.requiredAny || hasAnyPermission(item.requiredAny));
  const currentNavLabel = NAV_ITEMS.find((n) => n.id === section)?.label ?? 'Overview';

  const mobileDrawerContent = (
    <div className="flex flex-col h-full">
      <div className="h-14 px-5 bg-[#232527] flex items-center justify-between gap-2 shrink-0">
        <span className="font-display text-sm font-bold tracking-tight text-white whitespace-nowrap">
          Metro Ford Service
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Close navigation"
          className="p-1.5 text-slate-300 hover:text-white"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-4 py-3.5 bg-[#00aae7] text-white">
        <div className="text-[13px] font-semibold truncate">{user?.fullName}</div>
        <div className="text-[11.5px] opacity-90 truncate">
          {user?.roles.map((r) => r.name).join(', ')} {user?.branchName ? `· ${user.branchName}` : ''}
        </div>
      </div>

      <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto bg-white" aria-label="Mobile navigation">
        {visibleNavItems.map(({ id, label, icon: Icon }) => {
          const active = section === id;
          if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f3f5f7] flex items-center justify-center text-sm text-slate-600">
        Verifying authenticated session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSection(id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 text-[13.5px] font-medium rounded-md transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#e6f6fc] text-[#0077a8]'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-[#232527]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 bg-white shrink-0">
        <button
          type="button"
          onClick={() => {
            setMobileMenuOpen(false);
            setResetConfirmOpen(true);
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-[13.5px] font-medium text-slate-600 hover:text-[#232527] hover:bg-slate-100 rounded-md transition-colors whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Clear All Data
        </button>
      </div>
    </div>
  );

  const checkInBookingRecord = checkInBookingId
    ? db.bookings.find((b) => b.id === checkInBookingId)
    : undefined;
  const checkInVehicle = checkInBookingRecord
    ? db.vehicles.find((v) => v.id === checkInBookingRecord.vehicleId)
    : undefined;

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f3f5f7] flex items-center justify-center text-sm text-slate-600">
        Verifying authenticated session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F3F5F7] text-[#232527]">
      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="lg:hidden fixed inset-0 z-50 flex bg-slate-900/45"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <aside className="w-64 max-w-[85vw] bg-white h-full shadow-xl">
            {mobileDrawerContent}
          </aside>
        </div>
      )}

      {/* Tier 1: Charcoal Corporate Top Bar */}
      <header className="sticky top-0 z-30">
        <div className="bg-[#232527] text-white h-14 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="max-w-[1440px] w-full mx-auto flex items-center justify-between gap-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation"
                className="md:hidden p-1.5 -ml-1.5 text-slate-300 hover:text-white"
              >
                <Menu className="w-5 h-5" />
              </button>
              <button
                type="button"
                onClick={() => setSection('dashboard')}
                className="text-left min-w-0"
              >
                <span className="font-display text-[17px] sm:text-[18px] font-semibold tracking-[-0.02em] text-white whitespace-nowrap block">
                  Metro Ford Service
                </span>
              </button>
            </div>

            <div className="flex items-center gap-3 sm:gap-4 shrink-0">
              <div className="hidden sm:flex items-center gap-2 text-[12.5px] text-slate-200">
                <span className="font-medium text-white">{user.fullName}</span>
                <span className="px-2 py-0.5 rounded bg-[#34383b] border border-[#454a4f] text-[#6cd4ff] font-medium">
                  {user.roles[0]?.name ?? ROLE_LABELS[role]}
                </span>
                {user.branchName && (
                  <span className="hidden lg:inline text-slate-400">· {user.branchName}</span>
                )}
              </div>

              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[13px] font-medium text-slate-200 bg-[#34383b] border border-[#454a4f] rounded-md hover:border-[#00aae7] hover:text-white transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        </div>

        {/* Tier 2: Vibrant Azure-Cyan Primary Navigation Strip */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:block bg-[#00aae7] px-4 sm:px-6 lg:px-8"
        >
          <div className="max-w-[1440px] w-full mx-auto flex items-end gap-0.5 pt-2 overflow-x-auto">
            {visibleNavItems.map(({ id, label, icon: Icon }) => {
              const active = section === id;
              if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f3f5f7] flex items-center justify-center text-sm text-slate-600">
        Verifying authenticated session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSection(id)}
                  className={`font-display inline-flex items-center gap-2 px-3.5 lg:px-5 py-2.5 lg:py-3 text-[13.5px] lg:text-[14.5px] tracking-[-0.01em] transition-colors whitespace-nowrap shrink-0 rounded-t-sm ${
                    active
                      ? 'bg-white text-[#0077a8] font-semibold'
                      : 'text-white font-medium hover:bg-[#0094cb]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </nav>

        {/* Tier 3: Clean White Contextual Sub-Header Bar */}
        <div className="bg-white border-b border-[#E2E6EA] px-4 sm:px-6 lg:px-8">
          <div className="max-w-[1440px] w-full mx-auto min-h-14 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-[15px] min-w-0">
              <span className="text-[#0077a8] font-medium whitespace-nowrap shrink-0 hidden sm:inline">
                {ROLE_LABELS[role]}
              </span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-display text-[18px] font-semibold tracking-[-0.015em] text-[#1b2430] truncate whitespace-nowrap">
                {currentNavLabel}
              </h1>
            </div>
            <div className="shrink-0">{renderPrimaryHeaderAction()}</div>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main key={section} className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto mfs-page-enter">
          {section === 'dashboard' && (
            <DashboardView
              db={db}
              role={role}
              selectedTechnicianId={selectedTechnicianId}
              onSelectTechnician={setSelectedTechnicianId}
              onNavigate={setSection}
              onOpenNewBooking={() => {
                setSection('bookings');
                setNewBookingOpen(true);
              }}
              onOpenCheckIn={openCheckInModal}
              onOpenServiceRecord={(srId) => {
                setSelectedServiceRecordId(srId);
                setSection('workshop');
              }}
              onOpenAssistantWithContext={handleOpenAssistantWithContext}
            />
          )}

          {section === 'bookings' && (
            <ProtectedRoute anyOf={['booking.view']}>
              <BookingsView
                db={db}
                onCreateBooking={handleCreateBooking}
                onTransitionStatus={handleTransitionStatus}
                onOpenCheckIn={openCheckInModal}
                onOpenServiceRecord={(srId) => {
                  setSelectedServiceRecordId(srId);
                  setSection('workshop');
                }}
                newBookingOpen={newBookingOpen}
                onSetNewBookingOpen={setNewBookingOpen}
              />
            </ProtectedRoute>
          )}

          {section === 'customers' && (
            <ProtectedRoute anyOf={['customer.view', 'vehicle.view']}>
              <CustomersVehiclesView
                db={db}
                addCustomerOpen={addCustomerOpen}
                onSetAddCustomerOpen={setAddCustomerOpen}
                onCreateCustomer={handleCreateCustomer}
                onCreateVehicle={handleCreateVehicle}
              />
            </ProtectedRoute>
          )}

          {section === 'workshop' && (
            <ProtectedRoute anyOf={['workshop.view']}>
              <WorkshopView
                db={db}
                role={role}
                selectedServiceRecordId={selectedServiceRecordId}
                onSelectServiceRecord={setSelectedServiceRecordId}
                onRecordInspection={handleRecordInspection}
                onReviewRepairPlan={handleReviewRepairPlan}
                onAssignTechnician={handleAssignTechnician}
                onUpdateTask={handleUpdateTask}
                onRecordPartUsage={handleRecordPartUsage}
                onCompleteService={handleCompleteService}
                onOpenAssistantWithContext={handleOpenAssistantWithContext}
              />
            </ProtectedRoute>
          )}

          {section === 'inventory' && (
            <ProtectedRoute anyOf={['inventory.view']}>
              <InventoryView
                db={db}
                role={role}
                stockModalOpen={stockModalOpen}
                onSetStockModalOpen={setStockModalOpen}
                onCreatePart={handleCreatePart}
                onAdjustStock={handleAdjustStock}
              />
            </ProtectedRoute>
          )}

          {section === 'assistant' && (
            <ProtectedRoute anyOf={['assistant.use']}>
              <AssistantView
                db={db}
                activeSessionId={activeChatSessionId}
                onSelectSession={setActiveChatSessionId}
                onCreateSession={handleCreateChatSession}
                onDeleteSession={(id) => {
                  setDb((prev) => deleteChatSession(prev, id));
                  showToast('Chat session deleted.');
                }}
                onAppendMessage={handleAppendMessage}
                onExecuteChatAction={handleExecuteChatAction}
              />
            </ProtectedRoute>
          )}

          {section === 'admin' && (
            <ProtectedRoute anyOf={['users.view', 'roles.view', 'branches.view', 'audit_logs.view']}>
              <AdminPortalView onToast={showToast} />
            </ProtectedRoute>
          )}
      </main>

      {/* Vehicle Check-In Modal (F07) */}
      <Modal
        open={Boolean(checkInBookingId)}
        onClose={() => setCheckInBookingId(null)}
        title="Vehicle Check-In"
        subtitle={
          checkInBookingRecord
            ? `${checkInBookingRecord.bookingNumber} · ${checkInVehicle?.registrationNumber ?? ''}`
            : undefined
        }
      >
        <form onSubmit={handleCheckInSubmit} className="space-y-4">
          {checkInError && (
            <div className="p-3 bg-red-50 border border-red-200 rounded-lg text-[13.5px] text-red-800">{checkInError}</div>
          )}
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-slate-700">Odometer Reading (km)</span>
            <input
              type="number"
              min={0}
              value={checkInOdo}
              onChange={(e) => setCheckInOdo(Number(e.target.value))}
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg font-mono"
              required
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-slate-700">Reported Concern</span>
            <input
              type="text"
              value={checkInConcern}
              onChange={(e) => setCheckInConcern(e.target.value)}
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
              required
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[13.5px] font-medium text-slate-700">Initial Check-In Notes</span>
            <textarea
              rows={3}
              value={checkInNotes}
              onChange={(e) => setCheckInNotes(e.target.value)}
              placeholder="Visible body condition, warning lights, customer drop-off notes..."
              className="w-full px-3 py-2 text-[13.5px] bg-white border border-slate-200 rounded-lg"
            />
          </label>
          <div className="pt-2 flex justify-end gap-2.5">
            <button
              type="button"
              onClick={() => setCheckInBookingId(null)}
              className="px-4 py-2 text-[13.5px] font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#007fb2] rounded-md hover:bg-[#006891]"
            >
              Confirm Check-In
            </button>
          </div>
        </form>
      </Modal>

      {/* Clear All Data Confirmation */}
      <ConfirmDialog
        open={resetConfirmOpen}
        title="Clear All Data"
        description="Remove all customers, vehicles, bookings, service records, parts, stock movements, and chat conversations stored in this browser?"
        confirmLabel="Clear Data"
        destructive
        onClose={() => setResetConfirmOpen(false)}
        onConfirm={() => {
          const fresh = resetDatabase();
          setDb(fresh);
          setActiveChatSessionId('');
          setSelectedServiceRecordId(null);
          showToast('All local records cleared.');
        }}
      />

      {/* Lightweight Toast Feedback */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg border text-[13.5px] font-medium shadow-lg mfs-toast-enter ${
            toast.tone === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : 'bg-slate-900 border-slate-800 text-white'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
