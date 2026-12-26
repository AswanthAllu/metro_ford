import React, { useEffect, useRef, useState } from 'react';
import {
  BookingStatus,
  ChatSessionType,
  DealerDatabase,
  NavSection,
  PartActionType,
  RepairCategoryId,
  ServiceType,
  StockMovementType,
  TaskStatus,
} from './types/dealer';
import { PortalDashboard } from './components/PortalDashboard';
import { PortalLayout } from './components/PortalLayout';
import { CustomerAccountView } from './components/CustomerAccountView';
import { PartsRequestsView } from './components/PartsRequestsView';
import { portalForUser, portalPath, resolvePortalPath } from './portalRoutes';
import { BookingsView } from './components/BookingsView';
import { CustomersVehiclesView } from './components/CustomersVehiclesView';
import { WorkshopView } from './components/WorkshopView';
import { InventoryView } from './components/InventoryView';
import { AssistantView } from './components/AssistantView';
import { StaffChatView } from './components/StaffChatView';
import { AdminPortalView } from './components/AdminPortalView';
import { LoginPage } from './components/LoginPage';
import { dealerApi } from './services/api';
import { apiRequest } from './services/apiClient';
import { ProtectedRoute, useAuth } from './context/AuthContext';
import { BackendChecklistItem, BackendServiceType, fetchDealerWorkspace } from './services/workspaceSync';
import { Modal } from './components/ui/Modal';

const EMPTY_DATABASE: DealerDatabase = {
  vehicleModels: [], repairCategories: [], customers: [], vehicles: [], technicians: [],
  parts: [], bookings: [], bookingAllocations: [], warranties: [], serviceRecords: [],
  serviceTasks: [], serviceParts: [], stockMovements: [], chatSessions: [], chatMessages: [],
};

export default function App() {
  const { user, loading: authLoading, logout } = useAuth();
  const [db, setDb] = useState<DealerDatabase>(EMPTY_DATABASE);
  const [workspaceOwner, setWorkspaceOwner] = useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const currentUserId = useRef<string | null>(null);
  currentUserId.current = user?.id ?? null;
  const [serviceTypes, setServiceTypes] = useState<BackendServiceType[]>([]);
  const [proposals, setProposals] = useState<import('./services/workspaceSync').BackendProposal[]>([]);
  const [partsRequests, setPartsRequests] = useState<import('./services/workspaceSync').BackendPartsRequest[]>([]);
  const [checklists, setChecklists] = useState<BackendChecklistItem[]>([]);
  const portal = user ? portalForUser(user) : null;
  const role = portal?.role ?? null;
  const [pathname, setPathname] = useState(window.location.pathname);
  const section = portal && user ? resolvePortalPath(portal, pathname, user.permissions) : null;
  const setSection = (next: NavSection) => {
    if (!portal || !user) return;
    const path = portalPath(portal, next);
    if (!resolvePortalPath(portal, path, user.permissions)) return;
    window.history.pushState(null, '', path);
    setPathname(path);
  };

  const [selectedServiceRecordId, setSelectedServiceRecordId] = useState<string | null>(null);
  const [activeChatSessionId, setActiveChatSessionId] = useState<string>('');

  // Shared modal triggers
  const [newBookingOpen, setNewBookingOpen] = useState(false);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [stockModalOpen, setStockModalOpen] = useState(false);

  // Check-In modal state (F07)
  const [checkInBookingId, setCheckInBookingId] = useState<string | null>(null);
  const [checkInOdo, setCheckInOdo] = useState(0);
  const [checkInConcern, setCheckInConcern] = useState('');
  const [checkInNotes, setCheckInNotes] = useState('');
  const [checkInError, setCheckInError] = useState<string | null>(null);

  // Lightweight inline toast
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const syncWorkspace = async () => {
    const owner = user?.id;
    if (!owner) return;
    try {
      const ws = await fetchDealerWorkspace();
      if (currentUserId.current !== owner) return;
      setServiceTypes(ws.serviceTypes);
      setChecklists(ws.checklists);
      setProposals(ws.proposals);
      setPartsRequests(ws.partsRequests);
      setDb((prev) => ({
        ...ws.db,
        chatSessions: workspaceOwner === owner ? prev.chatSessions : [],
        chatMessages: workspaceOwner === owner ? prev.chatMessages : [],
      }));
      setWorkspaceOwner(owner);
      setWorkspaceError(null);
    } catch (error) {
      if (currentUserId.current !== owner) return;
      setWorkspaceError(error instanceof Error ? error.message : 'Unable to load the workspace.');
      setWorkspaceOwner(null);
    }
  };

  useEffect(() => {
    if (!user) return;
    setWorkspaceError(null);
    void syncWorkspace();
  }, [user?.id, user?.branchId]);

  useEffect(() => {
    const handlePopState = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!portal || pathname !== '/') return;
    const path = portalPath(portal, 'dashboard');
    window.history.replaceState(null, '', path);
    setPathname(path);
  }, [portal?.path, pathname]);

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

  const handleCheckInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkInBookingId) return;
    const bookingId = checkInBookingId;
    const bk = db.bookings.find((b) => b.id === bookingId);
    setCheckInError(null);

    const apiRes = await dealerApi.checkInBooking({
      booking_id: bookingId,
      service_type: bk?.serviceType ?? 'GENERAL',
      odometer: checkInOdo,
      concern: checkInConcern,
      initial_notes: checkInNotes,
    });
    if (!apiRes.ok || !apiRes.data) {
      setCheckInError(apiRes.error ?? 'Failed to check in vehicle.');
      return;
    }

    await syncWorkspace();
    setCheckInBookingId(null);
    if (role === 'SERVICE_MANAGER') {
      setSelectedServiceRecordId(apiRes.data.id);
      setSection('workshop');
      showToast('Vehicle checked in and opened in Workshop.');
    } else {
      showToast('Vehicle checked in and queued for Service Manager inspection.');
    }
  };

  const handleCreateBooking = async (input: {
    customerId: string;
    vehicleId: string;
    serviceType: ServiceType;
    startDate: string;
    durationDays: number;
    requestedServiceSummary: string;
    source: 'STAFF' | 'AI_ASSISTANT';
  }) => {
    const matchedType = serviceTypes.find((st) =>
      input.serviceType === 'GENERAL' ? st.category === 'SERVICE' : st.category === 'REPAIR',
    );
    if (!matchedType) return { ok: false, error: 'The selected service type is unavailable.' };
    const res = await dealerApi.createBooking({
      customer_id: input.customerId,
      vehicle_id: input.vehicleId,
      service_type_id: matchedType.id,
      booking_date: `${input.startDate}T10:00:00`,
      customer_concern: input.requestedServiceSummary,
      duration_days: input.durationDays,
      source: input.source,
    });
    if (!res.ok || !res.data) return { ok: false, error: res.error ?? 'Could not create booking.' };
    await syncWorkspace();
    showToast(`Booking ${res.data.booking_number ?? ''} saved.`);
    return { ok: true };
  };

  const handleTransitionStatus = async (bookingId: string, nextStatus: BookingStatus) => {
    if (nextStatus !== 'CANCELLED') {
      showToast('This booking transition is not available.', 'error');
      return;
    }
    const res = await dealerApi.cancelBooking(bookingId);
    if (!res.ok) {
      showToast(res.error ?? 'Failed to cancel booking.', 'error');
      return;
    }
    await syncWorkspace();
    showToast('Booking cancelled.');
  };

  const handleCreateCustomer = async (input: { fullName: string; phone: string; email: string; address: string }) => {
    const res = await dealerApi.createCustomer(input);
    if (!res.ok || !res.data) return { ok: false, error: res.error ?? 'Failed to save customer.' };
    await syncWorkspace();
    showToast('Customer saved.');
    return { ok: true, customerId: res.data.id };
  };

  const handleUpdateCustomer = async (
    customerId: string,
    input: { fullName: string; phone: string; email: string; address: string },
  ) => {
    const res = await dealerApi.updateCustomer(customerId, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error ?? 'Failed to update customer.' };
    await syncWorkspace();
    showToast('Customer updated.');
    return { ok: true };
  };

  const handleCreateVehicle = async (input: {
    customerId: string;
    modelId: string;
    registrationNumber: string;
    vin: string;
    year: number;
    color: string;
    odometerKm: number;
  }) => {
    const res = await dealerApi.createVehicle(input);
    if (!res.ok || !res.data) return { ok: false, error: res.error ?? 'Failed to save vehicle.' };
    await syncWorkspace();
    showToast('Vehicle saved.');
    return { ok: true, vehicleId: res.data.id };
  };

  const handleUpdateVehicle = async (
    vehicleId: string,
    input: {
      modelId: string;
      registrationNumber: string;
      vin: string;
      year: number;
      color: string;
      odometerKm: number;
    },
  ) => {
    const res = await dealerApi.updateVehicle(vehicleId, input);
    if (!res.ok || !res.data) return { ok: false, error: res.error ?? 'Failed to update vehicle.' };
    await syncWorkspace();
    showToast('Vehicle updated.');
    return { ok: true };
  };

  const handleRecordInspection = async (input: {
    serviceRecordId: string;
    issueDescription: string;
    inspectionNotes: string;
    repairCategoryId: RepairCategoryId;
    estimatedDays: number;
    recommendedPartIds: string[];
    recordedBy: string;
  }) => {
    const res = await dealerApi.recordInspection(input.serviceRecordId, {
        physicalFindings: input.issueDescription,
        diagnosticObservations: input.inspectionNotes,
        repairCategoryId: input.repairCategoryId,
        estimatedDays: input.estimatedDays,
        recommendedPartIds: input.recommendedPartIds,
    });
    if (!res.ok) return { ok: false, error: res.error ?? 'Failed to save inspection.' };
    await syncWorkspace();
    showToast('Inspection saved.');
    return { ok: true };
  };

  const handleReviewRepairPlan = async (input: {
    serviceRecordId: string;
    decision: 'APPROVE' | 'REJECT';
  }) => {
    const res = await apiRequest(`/api/workshop/services/${input.serviceRecordId}/repair-plan/review`, {
      method: 'POST', body: JSON.stringify({ decision: input.decision }),
    });
    if (!res.ok) return { ok: false, error: res.error ?? 'Failed to review repair plan.' };
    await syncWorkspace();
    showToast(input.decision === 'APPROVE' ? 'Repair plan approved.' : 'Repair plan rejected.');
    return { ok: true };
  };

  const handleAssignTechnician = async (input: { serviceRecordId: string; technicianId?: string; title?: string; requiredSkill?: string }) => {
    if (!input.technicianId) return { ok: false, error: 'Select an eligible technician.' };
    const service = db.serviceRecords.find((record) => record.id === input.serviceRecordId);
    if (!service) return { ok: false, error: 'Service order not found.' };
    const res = await dealerApi.assignTask(input.serviceRecordId, {
      technician_user_id: input.technicianId,
      title: input.title ?? 'Service Task',
      required_skill: input.requiredSkill ?? service.proposedCategoryId ?? service.inspection?.repairCategoryId ?? 'general_service',
    });
    if (!res.ok) return { ok: false, error: res.error ?? 'Failed to assign task.' };
    await syncWorkspace();
    showToast('Task assigned.');
    return { ok: true };
  };

  const handleUpdateTask = async (input: { taskId: string; status?: TaskStatus; workNotes: string }) => {
    const res = await apiRequest(`/api/workshop/tasks/${input.taskId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status: input.status, work_notes: input.workNotes }),
    });
    if (!res.ok) return { ok: false, error: res.error ?? 'Failed to update task.' };
    await syncWorkspace();
    showToast('Task updated.');
    return { ok: true };
  };

  const handleRecordPartUsage = async (input: {
    taskId: string;
    partId: string;
    actionType: PartActionType;
    quantity: number;
    notes: string;
  }) => {
    const res = await apiRequest(`/api/workshop/tasks/${input.taskId}/parts-consume`, {
      method: 'POST',
      body: JSON.stringify({
        part_id: input.partId,
        quantity: input.quantity,
        action_type: input.actionType,
        idempotency_key: `ui-${input.taskId}-${input.partId}-${Date.now()}`,
      }),
    });
    if (!res.ok) return { ok: false, error: res.error ?? 'Failed to record parts usage.' };
    await syncWorkspace();
    showToast('Parts usage recorded.');
    return { ok: true };
  };

  const handleCompleteService = async (serviceRecordId: string, workSummary: string) => {
    const res = await dealerApi.completeService(serviceRecordId, workSummary);
    if (!res.ok) return { ok: false, error: res.error ?? 'Failed to complete service.' };
    await syncWorkspace();
    showToast('Service completed.');
    return { ok: true };
  };

  const handleCreatePart = async (input: {
    partNumber: string;
    name: string;
    category: RepairCategoryId | 'general_service';
    compatibleModelIds: string[];
    quantityAvailable: number;
    reorderThreshold: number;
    unitPrice: number;
    actorRole: string;
  }) => {
    const res = await apiRequest('/api/inventory/parts', {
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
    });
    if (!res.ok) return { ok: false, error: res.error ?? 'Failed to add part.' };
    await syncWorkspace();
    showToast('Part added to catalogue.');
    return { ok: true };
  };

  const handleAdjustStock = async (input: {
    partId: string;
    movementType: Exclude<StockMovementType, 'SERVICE_DEDUCTION'>;
    quantityDelta: number;
    reason: string;
    actorRole: string;
  }) => {
    const res = await apiRequest(`/api/inventory/parts/${input.partId}/stock`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity_delta: input.quantityDelta, reason: input.reason }),
    });
    if (!res.ok) return { ok: false, error: res.error ?? 'Failed to adjust stock.' };
    await syncWorkspace();
    showToast('Stock updated.');
    return { ok: true };
  };

  const handleOpenAssistantWithContext = (_sessionType: ChatSessionType, serviceRecordId?: string) => {
    if (serviceRecordId) setSelectedServiceRecordId(serviceRecordId);
    setSection('assistant');
  };

  const checkInBookingRecord = checkInBookingId
    ? db.bookings.find((b) => b.id === checkInBookingId)
    : undefined;
  const checkInVehicle = checkInBookingRecord
    ? db.vehicles.find((v) => v.id === checkInBookingRecord.vehicleId)
    : undefined;

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#f5f6f7] flex items-center justify-center text-sm text-slate-600">
        Verifying authenticated session...
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  if (!role || !portal) {
    return <div role="alert" className="p-8">This account has no supported portal role or technician skill group. Contact an administrator. <button type="button" onClick={() => void logout()}>Sign Out</button></div>;
  }

  if (workspaceOwner !== user.id) {
    return (
      <div className="p-8" role={workspaceError ? 'alert' : 'status'}>
        {workspaceError ? (
          <>
            <p>Unable to load your workspace: {workspaceError}</p>
            <button type="button" onClick={() => { setWorkspaceError(null); void syncWorkspace(); }}>Retry</button>
            <button type="button" onClick={() => void logout()} className="ml-4">Sign Out</button>
          </>
        ) : 'Loading your workspace...'}
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#f5f6f7] text-[#232527]">
      <PortalLayout portal={portal} user={user} section={section} onNavigate={setSection} onLogout={() => void logout()}>
      <div key={section} className="mfs-page-enter">
          {!section && pathname !== '/' && (
            <div role="alert" className="rounded-xl border border-red-200 bg-white p-8">
              <h2 className="text-xl font-semibold">Access denied</h2>
              <p className="mt-2 text-sm text-slate-600">This page is not available in your portal.</p>
            </div>
          )}
          {section === 'dashboard' && (
            role === 'ADMIN' ? <AdminPortalView onToast={showToast} /> :
            <PortalDashboard db={db} portal={portal} userName={user.fullName}
              permissions={user.permissions} proposals={proposals} onRefresh={syncWorkspace} onNavigate={setSection}
              onOpenNewBooking={() => { setNewBookingOpen(true); setSection('bookings'); }}
              onOpenAddCustomer={() => { setAddCustomerOpen(true); setSection('customers'); }}
              onOpenCheckIn={openCheckInModal} />
          )}

          {(section === 'profile' || section === 'history') && role === 'CUSTOMER' && (
            <CustomerAccountView view={section} />
          )}
          {section === 'parts_requests' && (role === 'TECHNICIAN' || role === 'INVENTORY_MANAGER') && (
            <PartsRequestsView db={db} role={role} />
          )}

          {section === 'bookings' && (
            <ProtectedRoute anyOf={['booking.view']}>
              <BookingsView
                db={db}
                role={role}
                onCreateBooking={handleCreateBooking}
                onTransitionStatus={handleTransitionStatus}
                onOpenCheckIn={openCheckInModal}
                onOpenServiceRecord={(srId) => {
                  setSelectedServiceRecordId(srId);
                  setSection('workshop');
                }}
                onWorkspaceRefresh={syncWorkspace}
                onToast={showToast}
                newBookingOpen={newBookingOpen}
                onSetNewBookingOpen={setNewBookingOpen}
              />
            </ProtectedRoute>
          )}

          {section === 'customers' && (
            <ProtectedRoute anyOf={['customer.view', 'vehicle.view']}>
              <CustomersVehiclesView
                db={db}
                role={role}
                addCustomerOpen={addCustomerOpen}
                onSetAddCustomerOpen={setAddCustomerOpen}
                onCreateCustomer={handleCreateCustomer}
                onUpdateCustomer={handleUpdateCustomer}
                onCreateVehicle={handleCreateVehicle}
                onUpdateVehicle={handleUpdateVehicle}
              />
            </ProtectedRoute>
          )}

          {section === 'workshop' && (
            <ProtectedRoute anyOf={['workshop.view']}>
              <WorkshopView
                db={db}
                role={role}
                currentUserId={user.id}
                checklists={checklists}
                proposals={proposals}
                partsRequests={partsRequests}
                onWorkspaceRefresh={syncWorkspace}
                onToast={showToast}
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
                role={role}
                selectedServiceRecordId={selectedServiceRecordId}
                activeSessionId={activeChatSessionId}
                onSelectSession={setActiveChatSessionId}
                onWorkspaceRefresh={syncWorkspace}
                onToast={showToast}
              />
            </ProtectedRoute>
          )}

          {section === 'staff_chat' && (
            <ProtectedRoute anyOf={['chat.staff']}>
              <StaffChatView currentUserId={user.id} onToast={showToast} />
            </ProtectedRoute>
          )}

          {section === 'admin' && (
            <ProtectedRoute anyOf={['users.view', 'roles.view', 'branches.view', 'audit_logs.view']}>
              <AdminPortalView onToast={showToast} />
            </ProtectedRoute>
          )}
      </div>
      </PortalLayout>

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
              className="px-4 py-2 text-[13.5px] font-medium text-white bg-[#232527] rounded-md hover:bg-[#232527]"
            >
              Confirm Check-In
            </button>
          </div>
        </form>
      </Modal>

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
