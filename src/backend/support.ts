import { requireAuthenticatedUser, supabase } from './supabase';

export type TicketCategory =
  | 'account'
  | 'verification'
  | 'bug'
  | 'safety'
  | 'general'
  | 'feedback';

export type TicketPriority = 'low' | 'normal' | 'high' | 'urgent';

export type TicketStatus =
  | 'open'
  | 'in_progress'
  | 'waiting_user'
  | 'resolved'
  | 'closed';

export interface SupportTicket {
  id: string;
  ticketCode: string;
  userId: string | null;
  contactName: string;
  contactEmail: string;
  category: TicketCategory;
  priority: TicketPriority;
  status: TicketStatus;
  subject: string;
  description: string;
  aiSummary: string | null;
  assignedAdminId: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}

export interface TicketMessage {
  id: string;
  ticketId: string;
  senderType: 'user' | 'admin' | 'ai_bot' | 'system';
  senderId: string | null;
  message: string;
  createdAt: string;
  senderName?: string;
}

export type ContentReportTarget =
  | 'user'
  | 'post'
  | 'comment'
  | 'message'
  | 'opportunity';

export type ContentReportReason =
  | 'spam'
  | 'harassment'
  | 'impersonation'
  | 'inappropriate'
  | 'scam'
  | 'other';

export type ContentReportStatus =
  | 'pending'
  | 'reviewing'
  | 'action_taken'
  | 'dismissed';

export interface ContentReport {
  id: string;
  reporterId: string;
  targetType: ContentReportTarget;
  targetId: string;
  reason: ContentReportReason;
  details: string | null;
  status: ContentReportStatus;
  reviewedBy: string | null;
  adminNotes: string | null;
  createdAt: string;
  reviewedAt: string | null;
  reporterName?: string;
}

export interface BotMessage {
  role: 'user' | 'model' | 'assistant';
  content: string;
}

export interface SupportBotResponse {
  reply: string;
  suggestedActions: string[];
  shouldEscalate: boolean;
  suggestedCategory: TicketCategory;
}

function mapTicketRow(row: any): SupportTicket {
  return {
    id: row.id,
    ticketCode: row.ticket_code,
    userId: row.user_id ?? null,
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    category: row.category as TicketCategory,
    priority: row.priority as TicketPriority,
    status: row.status as TicketStatus,
    subject: row.subject,
    description: row.description,
    aiSummary: row.ai_summary ?? null,
    assignedAdminId: row.assigned_admin_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at ?? null,
  };
}

function mapMessageRow(row: any, senderName?: string): TicketMessage {
  return {
    id: row.id,
    ticketId: row.ticket_id,
    senderType: row.sender_type,
    senderId: row.sender_id ?? null,
    message: row.message,
    createdAt: row.created_at,
    senderName,
  };
}

// ============================================================================
// 1. User Contact & Tickets
// ============================================================================

export interface CreateSupportTicketInput {
  name: string;
  email: string;
  category: TicketCategory;
  subject: string;
  description: string;
  priority?: TicketPriority;
  aiTranscript?: string;
}

/**
 * Creates a new support ticket. Supports authenticated and anonymous users via RPC.
 * Dispatches an asynchronous confirmation email notification via Edge Function.
 */
export async function createSupportTicket(
  input: CreateSupportTicketInput
): Promise<{ ticket: SupportTicket }> {
  const cleanName = input.name.trim();
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanSubject = input.subject.trim();
  const cleanDesc = input.description.trim();

  if (!cleanName) throw new Error('Contact name is required.');
  if (!cleanEmail) throw new Error('Contact email is required.');
  if (!cleanSubject) throw new Error('Subject is required.');
  if (!cleanDesc) throw new Error('Description is required.');

  // Call the public RPC function to safely create ticket and initial thread message
  const { data: ticketData, error: rpcError } = await supabase.rpc(
    'create_public_contact_ticket',
    {
      p_contact_name: cleanName,
      p_contact_email: cleanEmail,
      p_category: input.category,
      p_subject: cleanSubject,
      p_description: cleanDesc,
      p_priority: input.priority ?? 'normal',
      p_ai_summary: input.aiTranscript?.trim() ?? null,
    }
  );

  if (rpcError) throw rpcError;
  const ticket = mapTicketRow(ticketData);

  // Trigger background confirmation email via Edge Function
  void supabase.functions
    .invoke('send-support-email', {
      body: {
        action: 'ticket_created',
        ticketCode: ticket.ticketCode,
        contactEmail: ticket.contactEmail,
        contactName: ticket.contactName,
        subject: ticket.subject,
        description: ticket.description,
      },
    })
    .catch((err) => {
      console.warn('Background email dispatch note:', err);
    });

  return { ticket };
}

/**
 * Retrieves all tickets associated with the authenticated user.
 */
export async function getMyTickets(): Promise<SupportTicket[]> {
  const user = await requireAuthenticatedUser();

  const { data, error } = await supabase
    .from('support_tickets')
    .select('*')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });

  if (error) throw error;
  return (data ?? []).map(mapTicketRow);
}

/**
 * Retrieves the full ticket detail and message thread for a given ticket ID.
 */
export async function getTicketThread(ticketId: string): Promise<{
  ticket: SupportTicket;
  messages: TicketMessage[];
}> {
  const [ticketRes, messagesRes] = await Promise.all([
    supabase.from('support_tickets').select('*').eq('id', ticketId).single(),
    supabase
      .from('ticket_messages')
      .select('*')
      .eq('ticket_id', ticketId)
      .order('created_at', { ascending: true }),
  ]);

  if (ticketRes.error) throw ticketRes.error;
  if (messagesRes.error) throw messagesRes.error;

  const ticket = mapTicketRow(ticketRes.data);
  const rawMessages = messagesRes.data ?? [];

  // Fetch admin sender names if applicable
  const adminIds = Array.from(
    new Set(
      rawMessages
        .filter((m: any) => m.sender_type === 'admin' && m.sender_id)
        .map((m: any) => m.sender_id)
    )
  );

  let adminNameMap = new Map<string, string>();
  if (adminIds.length > 0) {
    const { data: adminProfiles } = await supabase
      .from('profiles')
      .select('user_id, full_name')
      .in('user_id', adminIds);

    if (adminProfiles) {
      adminNameMap = new Map(adminProfiles.map((p: any) => [p.user_id, p.full_name]));
    }
  }

  const messages = rawMessages.map((m: any) => {
    let senderName = ticket.contactName;
    if (m.sender_type === 'admin') {
      senderName = adminNameMap.get(m.sender_id) || 'MSGI Support Admin';
    } else if (m.sender_type === 'ai_bot') {
      senderName = 'MSGI One AI Support';
    } else if (m.sender_type === 'system') {
      senderName = 'System';
    }
    return mapMessageRow(m, senderName);
  });

  return { ticket, messages };
}

/**
 * Adds a user reply to an existing ticket.
 */
export async function replyToTicket(
  ticketId: string,
  message: string
): Promise<TicketMessage> {
  const user = await requireAuthenticatedUser();
  const cleanMessage = message.trim();
  if (!cleanMessage) throw new Error('Reply message cannot be empty.');

  const { data, error } = await supabase
    .from('ticket_messages')
    .insert({
      ticket_id: ticketId,
      sender_type: 'user',
      sender_id: user.id,
      message: cleanMessage,
    })
    .select()
    .single();

  if (error) throw error;

  // Touch ticket updated_at and move from waiting_user -> in_progress
  await supabase
    .from('support_tickets')
    .update({
      status: 'in_progress',
      updated_at: new Date().toISOString(),
    })
    .eq('id', ticketId);

  return mapMessageRow(data);
}

// ============================================================================
// 2. Content & User Reports
// ============================================================================

export interface SubmitReportInput {
  targetType: ContentReportTarget;
  targetId: string;
  reason: ContentReportReason;
  details?: string;
}

/**
 * Submits a safety/content report with duplicate-report protection.
 */
export async function submitContentReport(
  input: SubmitReportInput
): Promise<ContentReport> {
  const user = await requireAuthenticatedUser();

  // Prevent spamming duplicate reports for the same item while one is pending review
  const { data: existingReport } = await supabase
    .from('content_reports')
    .select('*')
    .eq('reporter_id', user.id)
    .eq('target_type', input.targetType)
    .eq('target_id', input.targetId)
    .in('status', ['pending', 'reviewing'])
    .maybeSingle();

  if (existingReport) {
    throw new Error('You have already submitted a report for this content. Our moderation team is reviewing it.');
  }

  const { data, error } = await supabase
    .from('content_reports')
    .insert({
      reporter_id: user.id,
      target_type: input.targetType,
      target_id: input.targetId,
      reason: input.reason,
      details: input.details?.trim() ?? null,
      status: 'pending',
    })
    .select()
    .single();

  if (error) throw error;

  return {
    id: data.id,
    reporterId: data.reporter_id,
    targetType: data.target_type as ContentReportTarget,
    targetId: data.target_id,
    reason: data.reason as ContentReportReason,
    details: data.details,
    status: data.status as ContentReportStatus,
    reviewedBy: data.reviewed_by,
    adminNotes: data.admin_notes,
    createdAt: data.created_at,
    reviewedAt: data.reviewed_at,
  };
}

/**
 * Retrieves reports submitted by the current authenticated user.
 */
export async function getMyReports(): Promise<ContentReport[]> {
  const user = await requireAuthenticatedUser();

  const { data, error } = await supabase
    .from('content_reports')
    .select('*')
    .eq('reporter_id', user.id)
    .order('created_at', { ascending: false });

  if (error) throw error;

  return (data ?? []).map((r: any) => ({
    id: r.id,
    reporterId: r.reporter_id,
    targetType: r.target_type as ContentReportTarget,
    targetId: r.target_id,
    reason: r.reason as ContentReportReason,
    details: r.details,
    status: r.status as ContentReportStatus,
    reviewedBy: r.reviewed_by,
    adminNotes: r.admin_notes,
    createdAt: r.created_at,
    reviewedAt: r.reviewed_at,
  }));
}

// ============================================================================
// 3. AI Support Bot Triage
// ============================================================================

/**
 * Queries the MSGI One AI Support Bot Edge Function (`support-ai-bot`).
 * Provides grounded triage answers and fallback suggestions.
 */
export async function askSupportBot(input: {
  message: string;
  history?: BotMessage[];
  userContext?: Record<string, any>;
}): Promise<SupportBotResponse> {
  const cleanMessage = input.message.trim();
  if (!cleanMessage) {
    return {
      reply: 'How can I assist you with MSGI One today?',
      suggestedActions: [
        'How do I verify alumni status?',
        'How does the Live Map work?',
        'Contact human support',
      ],
      shouldEscalate: false,
      suggestedCategory: 'general',
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke('support-ai-bot', {
      body: {
        message: cleanMessage,
        history: input.history ?? [],
        userContext: input.userContext ?? {},
      },
    });

    if (error || !data) {
      throw error || new Error('No response from AI support service');
    }

    return {
      reply: data.reply || 'Thank you for reaching out. How else can I assist you?',
      suggestedActions: Array.isArray(data.suggestedActions)
        ? data.suggestedActions
        : ['Contact human support'],
      shouldEscalate: Boolean(data.shouldEscalate),
      suggestedCategory: (data.suggestedCategory as TicketCategory) || 'general',
    };
  } catch (err) {
    console.warn('AI Support Bot fallback triggered:', err);
    return {
      reply:
        "I'm here to help with MSGI One! You can verify your alumni status in Profile > Verify, browse jobs in Opportunities, or update your location privacy in Settings. Would you like to connect with a member of our admin team?",
      suggestedActions: [
        'Create a Support Ticket',
        'Alumni Verification Help',
        'Password Reset Help',
      ],
      shouldEscalate: true,
      suggestedCategory: 'general',
    };
  }
}

/**
 * Converts an AI chat dialogue into a formal human support ticket with AI summary.
 */
export async function escalateBotChatToTicket(input: {
  name: string;
  email: string;
  history: BotMessage[];
  subject?: string;
}): Promise<{ ticket: SupportTicket }> {
  const summaryTranscript = input.history
    .map((msg) => `${msg.role === 'user' ? 'User' : 'AI Bot'}: ${msg.content}`)
    .join('\n\n');

  const defaultSubject =
    input.subject ||
    (input.history.length > 0 ? input.history[0].content.slice(0, 50) : 'Support Assistance Request');

  return createSupportTicket({
    name: input.name,
    email: input.email,
    category: 'general',
    subject: `[AI Escalation] ${defaultSubject}`,
    description: `User requested human assistance via AI Support Bot.\n\nConversation Transcript:\n${summaryTranscript}`,
    aiTranscript: summaryTranscript,
    priority: 'normal',
  });
}

// ============================================================================
// 4. Admin Ticket & Report Management
// ============================================================================

/**
 * Retrieves all tickets for administrators with optional filtering.
 */
export async function getAdminTickets(filters?: {
  status?: TicketStatus | 'all';
  category?: TicketCategory | 'all';
  priority?: TicketPriority | 'all';
}): Promise<SupportTicket[]> {
  await requireAuthenticatedUser();

  let query = supabase
    .from('support_tickets')
    .select('*')
    .order('updated_at', { ascending: false });

  if (filters?.status && filters.status !== 'all') {
    query = query.eq('status', filters.status);
  }
  if (filters?.category && filters.category !== 'all') {
    query = query.eq('category', filters.category);
  }
  if (filters?.priority && filters.priority !== 'all') {
    query = query.eq('priority', filters.priority);
  }

  const { data, error } = await query;
  if (error) throw error;

  return (data ?? []).map(mapTicketRow);
}

/**
 * Updates a ticket's status, priority, or assigned admin.
 * If status is resolved, records resolved_at and sends notification email.
 */
export async function updateAdminTicket(
  ticketId: string,
  patch: {
    status?: TicketStatus;
    priority?: TicketPriority;
    assignedAdminId?: string | null;
  }
): Promise<SupportTicket> {
  await requireAuthenticatedUser();

  const updates: Record<string, any> = {
    ...patch,
    updated_at: new Date().toISOString(),
  };

  if (patch.status === 'resolved' || patch.status === 'closed') {
    updates.resolved_at = new Date().toISOString();
  }

  const { data, error } = await supabase
    .from('support_tickets')
    .update(updates)
    .eq('id', ticketId)
    .select()
    .single();

  if (error) throw error;
  const ticket = mapTicketRow(data);

  if (patch.status === 'resolved') {
    void supabase.functions
      .invoke('send-support-email', {
        body: {
          action: 'ticket_resolved',
          ticketCode: ticket.ticketCode,
          contactEmail: ticket.contactEmail,
          contactName: ticket.contactName,
          subject: ticket.subject,
        },
      })
      .catch((err) => console.warn('Resolution email dispatch note:', err));
  }

  return ticket;
}

/**
 * Posts an admin reply to a ticket and optionally sends an email notification to the user.
 */
export async function replyAsAdmin(
  ticketId: string,
  message: string,
  options?: { sendEmail?: boolean }
): Promise<TicketMessage> {
  const admin = await requireAuthenticatedUser();
  const cleanMessage = message.trim();
  if (!cleanMessage) throw new Error('Reply cannot be empty.');

  const { data, error } = await supabase
    .from('ticket_messages')
    .insert({
      ticket_id: ticketId,
      sender_type: 'admin',
      sender_id: admin.id,
      message: cleanMessage,
    })
    .select()
    .single();

  if (error) throw error;

  // Update ticket to waiting_user
  const { data: updatedTicket } = await supabase
    .from('support_tickets')
    .update({
      status: 'waiting_user',
      updated_at: new Date().toISOString(),
    })
    .eq('id', ticketId)
    .select()
    .single();

  if (options?.sendEmail !== false && updatedTicket) {
    void supabase.functions
      .invoke('send-support-email', {
        body: {
          action: 'admin_reply',
          ticketCode: updatedTicket.ticket_code,
          contactEmail: updatedTicket.contact_email,
          contactName: updatedTicket.contact_name,
          subject: updatedTicket.subject,
          adminReply: cleanMessage,
        },
      })
      .catch((err) => console.warn('Admin reply email dispatch note:', err));
  }

  return mapMessageRow(data, 'MSGI Support Admin');
}

/**
 * Retrieves all submitted content reports for admin moderation review.
 */
export async function getAdminReports(filters?: {
  status?: ContentReportStatus | 'all';
}): Promise<ContentReport[]> {
  await requireAuthenticatedUser();

  let query = supabase
    .from('content_reports')
    .select('*')
    .order('created_at', { ascending: false });

  if (filters?.status && filters.status !== 'all') {
    query = query.eq('status', filters.status);
  }

  const { data, error } = await query;
  if (error) throw error;

  const reports = (data ?? []) as any[];
  if (reports.length === 0) return [];

  const reporterIds = Array.from(new Set(reports.map((r) => r.reporter_id)));
  const { data: reporters } = await supabase
    .from('profiles')
    .select('user_id, full_name')
    .in('user_id', reporterIds);

  const reporterMap = new Map((reporters ?? []).map((p: any) => [p.user_id, p.full_name]));

  return reports.map((r) => ({
    id: r.id,
    reporterId: r.reporter_id,
    targetType: r.target_type as ContentReportTarget,
    targetId: r.target_id,
    reason: r.reason as ContentReportReason,
    details: r.details,
    status: r.status as ContentReportStatus,
    reviewedBy: r.reviewed_by,
    adminNotes: r.admin_notes,
    createdAt: r.created_at,
    reviewedAt: r.reviewed_at,
    reporterName: reporterMap.get(r.reporter_id) || 'Anonymous Reporter',
  }));
}

/**
 * Resolves or dismisses a moderation report with administrative notes.
 */
export async function reviewAdminReport(
  reportId: string,
  decision: 'reviewing' | 'action_taken' | 'dismissed',
  adminNotes?: string
): Promise<ContentReport> {
  const admin = await requireAuthenticatedUser();

  const { data, error } = await supabase
    .from('content_reports')
    .update({
      status: decision,
      reviewed_by: admin.id,
      reviewed_at: new Date().toISOString(),
      admin_notes: adminNotes?.trim() ?? null,
    })
    .eq('id', reportId)
    .select()
    .single();

  if (error) throw error;

  return {
    id: data.id,
    reporterId: data.reporter_id,
    targetType: data.target_type as ContentReportTarget,
    targetId: data.target_id,
    reason: data.reason as ContentReportReason,
    details: data.details,
    status: data.status as ContentReportStatus,
    reviewedBy: data.reviewed_by,
    adminNotes: data.admin_notes,
    createdAt: data.created_at,
    reviewedAt: data.reviewed_at,
  };
}
