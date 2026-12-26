import { apiRequest, ApiResult } from './apiClient';

export interface ChatSessionDto {
  id: string;
  title: string | null;
}

export interface ChatMessageDto {
  id: string;
  session_id: string;
  sender_type: string;
  agent_name: string | null;
  message_text: string;
  created_at: string;
}

export interface StaffChatMessageDto {
  id: string;
  channel: string;
  sender_user_id: string;
  sender_name: string;
  sender_role: string;
  recipient_user_id: string | null;
  message_text: string;
  created_at: string;
}

export interface AiRepairAnalysisDto {
  proposalId: string;
  agentName: string;
  vehicleLabel: string;
  confirmedObservations: string[];
  suspectedFaults: string[];
  possibleCauses: string[];
  missingDiagnosticInfo: string[];
  recommendedFurtherChecks: string[];
  proposedRepairActions: Array<{
    description: string;
    requiredSkills: string[];
    suggestedPartIds: string[];
    estimatedDurationHours: number;
  }>;
  estimatedCost: {
    partsTotal: number;
    labourTotal: number;
    estimatedTotal: number;
    pricingSource: string;
  };
  proposalStatus: string;
  mode?: string;
  aiNarrative?: string;
}

export const dealerApi = {
  createCustomer: (payload: { fullName: string; phone: string; email: string; address: string }) =>
    apiRequest<{ id: string; full_name: string }>('/api/dealer/customers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateCustomer: (customerId: string, payload: { fullName?: string; phone?: string; email?: string; address?: string }) =>
    apiRequest<{ id: string; full_name: string }>(`/api/dealer/customers/${customerId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  createVehicle: (payload: {
    customerId: string;
    modelId: string;
    registrationNumber: string;
    vin: string;
    year: number;
    color: string;
    odometerKm: number;
  }) =>
    apiRequest<{ id: string; registration_number: string }>('/api/dealer/vehicles', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateVehicle: (
    vehicleId: string,
    payload: {
      modelId?: string;
      registrationNumber?: string;
      vin?: string;
      year?: number;
      color?: string;
      odometerKm?: number;
    },
  ) =>
    apiRequest<{ id: string; registration_number: string }>(`/api/dealer/vehicles/${vehicleId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  createBooking: (payload: {
    customer_id: string;
    vehicle_id: string;
    service_type_id: string;
    booking_date: string;
    customer_concern: string;
    duration_days: number;
    source: string;
  }) =>
    apiRequest<{ id: string; booking_number?: string; status: string }>('/api/bookings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  cancelBooking: (bookingId: string) =>
    apiRequest<{ id: string; status: string }>(`/api/bookings/${bookingId}/cancel`, {
      method: 'POST',
    }),

  rescheduleBooking: (bookingId: string, bookingDate: string) =>
    apiRequest<{ id: string; booking_date: string }>(`/api/bookings/${bookingId}/reschedule`, {
      method: 'PATCH',
      body: JSON.stringify({ booking_date: bookingDate }),
    }),

  checkInBooking: (payload: {
    booking_id: string;
    service_type: string;
    odometer: number;
    concern: string;
    initial_notes: string;
  }) =>
    apiRequest<{ id: string; booking_id: string }>('/api/workshop/services/check-in', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateChecklistItem: (srId: string, itemId: string, status: string, naReason?: string) =>
    apiRequest(`/api/workshop/services/${srId}/checklist/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, na_reason: naReason ?? null }),
    }),

  recordInspection: (
    srId: string,
    payload: {
      physicalFindings: string;
      diagnosticObservations: string;
      repairCategoryId: string;
      estimatedDays: number;
      recommendedPartIds: string[];
    },
  ) =>
    apiRequest<{ id: string }>(`/api/workshop/services/${srId}/inspections`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runAiRepairAnalysis: (srId: string): Promise<ApiResult<AiRepairAnalysisDto>> =>
    apiRequest<AiRepairAnalysisDto>(`/api/workshop/services/${srId}/ai-repair-analysis`, {
      method: 'POST',
    }),

  getServiceManagerAiChat: (): Promise<ApiResult<{ messages: Array<{ role: 'user' | 'assistant'; content: string }> }>> =>
    apiRequest<{ messages: Array<{ role: 'user' | 'assistant'; content: string }> }>('/api/workshop/ai-chat'),

  serviceManagerAiChat: (payload: {
    service_order_id?: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  }): Promise<ApiResult<{ reply: string }>> =>
    apiRequest<{ reply: string }>('/api/workshop/ai-chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  releaseUnusedParts: (srId: string, partNumber?: string) =>
    apiRequest(`/api/workshop/services/${srId}/parts/release`, {
      method: 'POST',
      body: JSON.stringify({ part_number: partNumber }),
    }),

  reviseRepairPlan: (
    srId: string,
    payload: { items: Array<{ description: string; category: string; estimated_cost?: number; suggested_part_ids?: string[] }>; estimated_days: number; estimated_total?: number; notes?: string },
  ) =>
    apiRequest<{ id: string }>(`/api/workshop/services/${srId}/repair-plan/revise`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reviewRepairPlan: (srId: string, decision: 'APPROVE' | 'REJECT', customerApproved = true) =>
    apiRequest(`/api/workshop/services/${srId}/repair-plan/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, customer_approved: customerApproved }),
    }),

  assignTask: (
    srId: string,
    payload: { technician_user_id: string; title: string; required_skill: string },
  ) =>
    apiRequest<{ id: string }>(`/api/workshop/services/${srId}/assign`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateTaskStatus: (taskId: string, status: string, workNotes?: string) =>
    apiRequest(`/api/workshop/tasks/${taskId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, work_notes: workNotes }),
    }),

  reviewTask: (taskId: string, decision: 'APPROVE' | 'REJECT', reason?: string) =>
    apiRequest(`/api/workshop/tasks/${taskId}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, reason: reason ?? '' }),
    }),

  consumeTaskPart: (
    taskId: string,
    payload: { part_id: string; quantity: number; action_type: string; idempotency_key: string },
  ) =>
    apiRequest(`/api/workshop/tasks/${taskId}/parts-consume`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  completeService: (srId: string, workSummary: string) =>
    apiRequest(`/api/workshop/services/${srId}/complete`, {
      method: 'POST',
      body: JSON.stringify({ work_summary: workSummary }),
    }),

  getSchedulingSuggestions: () =>
    apiRequest<Array<{
      taskId: string;
      taskCode?: string;
      currentTechnicianId?: string | null;
      suggestedTechnicianId: string;
      suggestedTechnicianName: string;
      reason: string;
    }>>('/api/workshop/scheduling/suggestions'),

  getInventoryDashboard: () =>
    apiRequest<{
      totalParts: number;
      activeParts: number;
      availableStock: number;
      reservedStock: number;
      consumedStock: number;
      lowStockParts: number;
      outOfStockParts: number;
      pendingRequests: number;
    }>('/api/inventory/dashboard'),

  createPart: (payload: {
    part_number: string;
    name: string;
    description?: string;
    category: string;
    compatible_models: string[];
    on_hand_qty: number;
    reorder_level: number;
    unit_price: number;
  }) =>
    apiRequest<{ id: string }>('/api/inventory/parts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updatePart: (
    partId: string,
    payload: {
      part_number?: string;
      name?: string;
      description?: string;
      category?: string;
      compatible_models?: string[];
      reorder_level?: number;
      unit_price?: number;
      is_active?: boolean;
    },
  ) =>
    apiRequest<{ id: string }>(`/api/inventory/parts/${partId}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  adjustStock: (partId: string, quantityDelta: number, reason: string, movementType?: string) =>
    apiRequest(`/api/inventory/parts/${partId}/stock`, {
      method: 'PATCH',
      body: JSON.stringify({ quantity_delta: quantityDelta, reason, movement_type: movementType }),
    }),

  listPartsRequests: () =>
    apiRequest<Array<{
      id: string;
      part_id: string;
      part_number: string;
      part_name: string;
      available_qty?: number;
      service_order_id: string;
      task_id: string | null;
      technician_name?: string;
      vehicle_reg?: string;
      quantity: number;
      status: string;
      rejection_reason?: string | null;
      created_at: string;
    }>>('/api/inventory/parts-requests'),

  createPartsRequest: (payload: { part_id: string; service_order_id: string; task_id?: string; quantity: number }) =>
    apiRequest<{ id: string; status: string; quantity: number }>('/api/inventory/parts-requests', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  reviewPartsRequest: (reqId: string, decision: 'APPROVE' | 'REJECT', reason?: string) =>
    apiRequest<{ id: string; status: string; rejection_reason?: string }>(`/api/inventory/parts-requests/${reqId}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    }),

  // Customer AI Chat (session-based)
  listChatSessions: () => apiRequest<ChatSessionDto[]>('/api/chat/sessions'),
  createChatSession: (title: string) =>
    apiRequest<ChatSessionDto>('/api/chat/sessions', {
      method: 'POST',
      body: JSON.stringify({ title }),
    }),
  getChatMessages: (sessionId: string) =>
    apiRequest<ChatMessageDto[]>(`/api/chat/sessions/${sessionId}/messages`),
  sendChatMessage: (sessionId: string, messageText: string) =>
    apiRequest<ChatMessageDto[]>(`/api/chat/sessions/${sessionId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message_text: messageText }),
    }),

  // Staff Internal Chat
  listStaffChatMessages: (channel = 'WORKSHOP_GENERAL') =>
    apiRequest<StaffChatMessageDto[]>(`/api/staff-chat/messages?channel=${encodeURIComponent(channel)}`),
  sendStaffChatMessage: (channel: string, messageText: string) =>
    apiRequest<StaffChatMessageDto>('/api/staff-chat/messages', {
      method: 'POST',
      body: JSON.stringify({ channel, message_text: messageText }),
    }),
};
