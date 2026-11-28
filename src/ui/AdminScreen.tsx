import { useCallback, useEffect, useState } from "react";
import { Avatar, GlassPanel, Icon, TopBar } from "./chrome";
import { Button, InlineMessage } from "../settings/ui";
import {
  getAdminStats,
  getPendingVerifications,
  reviewVerification,
  type AdminStats,
  type PendingVerificationItem,
} from "../backend/admin";
import {
  getAdminReports,
  getAdminTickets,
  getTicketThread,
  replyAsAdmin,
  reviewAdminReport,
  updateAdminTicket,
  type ContentReport,
  type SupportTicket,
  type TicketMessage,
  type TicketStatus,
} from "../backend/support";
import {
  createAccessCode,
  listAccessCodes,
  revokeAccessCode,
  type AlumniAccessCode,
} from "../backend/accessCodes";
import type { InstitutionCode } from "../backend/onboarding";

type AdminTab = "codes" | "verifications" | "tickets" | "reports";

export default function AdminScreen({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<AdminTab>("codes");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [codes, setCodes] = useState<AlumniAccessCode[]>([]);
  const [verifications, setVerifications] = useState<PendingVerificationItem[]>(
    [],
  );
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [reports, setReports] = useState<ContentReport[]>([]);
  const [selectedTicket, setSelectedTicket] = useState<SupportTicket | null>(
    null,
  );
  const [ticketMessages, setTicketMessages] = useState<TicketMessage[]>([]);
  const [replyText, setReplyText] = useState("");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // New access-code generator form
  const [newName, setNewName] = useState("");
  const [newInst, setNewInst] = useState<InstitutionCode>("MSEC");
  const [newDept, setNewDept] = useState("CSE");
  const [newYear, setNewYear] = useState("2024");
  const [newEmail, setNewEmail] = useState("");
  const [creatingCode, setCreatingCode] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [statsRes, codesRes, verifRes, ticketsRes, reportsRes] =
        await Promise.all([
          getAdminStats(),
          listAccessCodes().catch(() => []),
          getPendingVerifications(),
          getAdminTickets({ status: "all" }).catch(() => []),
          getAdminReports({ status: "all" }).catch(() => []),
        ]);
      setStats(statsRes);
      setCodes(codesRes);
      setVerifications(verifRes);
      setTickets(ticketsRes);
      setReports(reportsRes);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load admin dashboard.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateCode = async () => {
    if (!newName.trim() || creatingCode) return;
    setCreatingCode(true);
    setNotice(null);
    setError(null);
    try {
      const created = await createAccessCode({
        expectedFullName: newName.trim(),
        institutionCode: newInst,
        departmentName: newDept.trim() || undefined,
        graduationYear: Number(newYear) || new Date().getFullYear(),
        assignedEmail: newEmail.trim() || undefined,
      });
      setCodes((prev) => [created, ...prev]);
      setNewName("");
      setNewEmail("");
      setNotice(`Generated one-time code: ${created.code}`);
      try {
        await navigator.clipboard.writeText(created.code);
      } catch {
        // Ignore clipboard errors
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not generate access code.",
      );
    } finally {
      setCreatingCode(false);
    }
  };

  const handleCopyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setNotice(`Copied ${code} to clipboard.`);
    } catch {
      setNotice(`Code: ${code}`);
    }
  };

  const handleRevokeCode = async (codeId: string) => {
    setBusyId(codeId);
    setNotice(null);
    setError(null);
    try {
      await revokeAccessCode(codeId);
      setCodes((prev) =>
        prev.map((c) => (c.id === codeId ? { ...c, status: "revoked" } : c)),
      );
      setNotice("Access code revoked.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke code.");
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewVerification = async (
    id: string,
    decision: "approved" | "rejected",
  ) => {
    setBusyId(id);
    setNotice(null);
    setError(null);
    try {
      await reviewVerification(id, decision);
      setVerifications((prev) => prev.filter((item) => item.id !== id));
      setNotice(`Verification ${decision}.`);
      const nextStats = await getAdminStats().catch(() => null);
      if (nextStats) setStats(nextStats);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update verification.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const openTicket = async (ticket: SupportTicket) => {
    setBusyId(ticket.id);
    setError(null);
    try {
      const thread = await getTicketThread(ticket.id);
      setSelectedTicket(thread.ticket);
      setTicketMessages(thread.messages);
      setReplyText("");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not open ticket thread.",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleAdminReply = async () => {
    if (!selectedTicket || !replyText.trim()) return;
    setBusyId(selectedTicket.id);
    setError(null);
    try {
      const msg = await replyAsAdmin(selectedTicket.id, replyText.trim(), {
        sendEmail: true,
      });
      setTicketMessages((prev) => [...prev, msg]);
      setReplyText("");
      setNotice("Reply sent to user.");
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send reply.");
    } finally {
      setBusyId(null);
    }
  };

  const handleTicketStatus = async (ticketId: string, status: TicketStatus) => {
    setBusyId(ticketId);
    setError(null);
    try {
      const updated = await updateAdminTicket(ticketId, { status });
      setTickets((prev) =>
        prev.map((t) => (t.id === updated.id ? updated : t)),
      );
      if (selectedTicket?.id === updated.id) setSelectedTicket(updated);
      setNotice(
        `Ticket ${updated.ticketCode} marked ${status.replace("_", " ")}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update ticket.");
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewReport = async (
    reportId: string,
    decision: "reviewing" | "action_taken" | "dismissed",
  ) => {
    setBusyId(reportId);
    setError(null);
    try {
      const updated = await reviewAdminReport(reportId, decision);
      setReports((prev) =>
        prev.map((r) =>
          r.id === updated.id ? { ...r, status: updated.status } : r,
        ),
      );
      setNotice(`Report marked as ${decision.replace("_", " ")}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update report.");
    } finally {
      setBusyId(null);
    }
  };

  const inputStyle = {
    width: "100%",
    padding: "9px 11px",
    borderRadius: "10px",
    border: "1px solid rgba(148, 163, 184, 0.35)",
    background: "transparent",
    color: "inherit",
    fontSize: "0.88rem",
  };

  if (selectedTicket) {
    return (
      <div className="screen">
        <TopBar
          title={selectedTicket.ticketCode}
          onBack={() => setSelectedTicket(null)}
        />
        <div
          className="content"
          style={{ display: "flex", flexDirection: "column", gap: "12px" }}
        >
          <GlassPanel className="profile-section">
            <p className="eyebrow">
              {selectedTicket.category.toUpperCase()} ·{" "}
              {selectedTicket.status.replace("_", " ").toUpperCase()}
            </p>
            <h2 style={{ margin: "4px 0" }}>{selectedTicket.subject}</h2>
            <p style={{ fontSize: "0.86rem", opacity: 0.85 }}>
              {selectedTicket.contactName} ({selectedTicket.contactEmail})
            </p>
            <div
              style={{
                display: "flex",
                gap: "8px",
                marginTop: "10px",
                flexWrap: "wrap",
              }}
            >
              <Button
                variant="secondary"
                className="set-button--compact"
                disabled={busyId === selectedTicket.id}
                onClick={() =>
                  void handleTicketStatus(selectedTicket.id, "in_progress")
                }
              >
                In Progress
              </Button>
              <Button
                variant="primary"
                className="set-button--compact"
                disabled={busyId === selectedTicket.id}
                onClick={() =>
                  void handleTicketStatus(selectedTicket.id, "resolved")
                }
              >
                Mark Resolved
              </Button>
            </div>
          </GlassPanel>

          {notice && <InlineMessage tone="success">{notice}</InlineMessage>}
          {error && <InlineMessage tone="error">{error}</InlineMessage>}

          <GlassPanel className="profile-section">
            <p className="eyebrow">CONVERSATION THREAD</p>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                marginTop: "8px",
              }}
            >
              {ticketMessages.map((m) => (
                <div
                  key={m.id}
                  style={{
                    padding: "10px",
                    borderRadius: "10px",
                    background:
                      m.senderType === "admin"
                        ? "rgba(216, 188, 131, 0.14)"
                        : "rgba(148, 163, 184, 0.12)",
                  }}
                >
                  <strong style={{ fontSize: "0.82rem" }}>
                    {m.senderName || m.senderType}
                  </strong>
                  <p
                    style={{
                      margin: "4px 0 0",
                      whiteSpace: "pre-wrap",
                      fontSize: "0.88rem",
                    }}
                  >
                    {m.message}
                  </p>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", gap: "8px", marginTop: "12px" }}>
              <input
                type="text"
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Write admin reply…"
                style={inputStyle}
              />
              <Button
                busy={busyId === selectedTicket.id}
                disabled={!replyText.trim()}
                onClick={() => void handleAdminReply()}
              >
                <Icon name="send" size={15} /> Send
              </Button>
            </div>
          </GlassPanel>
        </div>
      </div>
    );
  }

  return (
    <div className="screen">
      <TopBar
        title="Admin Console"
        onBack={onBack}
        action={
          <button
            className="icon-button"
            onClick={() => void loadAll()}
            aria-label="Refresh admin dashboard"
          >
            <Icon name="spark" />
          </button>
        }
      />
      <div
        className="content"
        style={{ display: "flex", flexDirection: "column", gap: "12px" }}
      >
        {stats && (
          <GlassPanel className="profile-section">
            <p className="eyebrow">NETWORK OVERVIEW</p>
            <div className="detail-grid" style={{ marginTop: "8px" }}>
              <span>
                <small>Total Users</small>
                <b>{stats.totalUsers}</b>
              </span>
              <span>
                <small>Verified Alumni</small>
                <b>{stats.verifiedAlumni}</b>
              </span>
              <span>
                <small>Active Codes</small>
                <b>{codes.filter((c) => c.status === "active").length}</b>
              </span>
              <span>
                <small>Published Posts</small>
                <b>{stats.publishedPosts}</b>
              </span>
            </div>
          </GlassPanel>
        )}

        <div className="inbox-tabs">
          <button
            className={tab === "codes" ? "active" : ""}
            onClick={() => setTab("codes")}
          >
            Codes ({codes.length})
          </button>
          <button
            className={tab === "verifications" ? "active" : ""}
            onClick={() => setTab("verifications")}
          >
            Verify ({verifications.length})
          </button>
          <button
            className={tab === "tickets" ? "active" : ""}
            onClick={() => setTab("tickets")}
          >
            Tickets ({tickets.length})
          </button>
          <button
            className={tab === "reports" ? "active" : ""}
            onClick={() => setTab("reports")}
          >
            Reports ({reports.length})
          </button>
        </div>

        {notice && <InlineMessage tone="success">{notice}</InlineMessage>}
        {error && <InlineMessage tone="error">{error}</InlineMessage>}

        {loading ? (
          <div className="empty-state">
            <h3>Loading admin queue…</h3>
          </div>
        ) : tab === "codes" ? (
          <>
            <GlassPanel className="profile-section">
              <p className="eyebrow">GENERATE ONE-TIME ALUMNI CODE</p>
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                  marginTop: "8px",
                }}
              >
                <input
                  placeholder="Full Name (must match college record, e.g. Sam)"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  style={inputStyle}
                />
                <div style={{ display: "flex", gap: "8px" }}>
                  <select
                    value={newInst}
                    onChange={(e) =>
                      setNewInst(e.target.value as InstitutionCode)
                    }
                    style={inputStyle}
                  >
                    <option value="MSEC">MSEC</option>
                    <option value="MSSM">MSSM</option>
                    <option value="MCW">MCW</option>
                  </select>
                  <input
                    placeholder="Dept (e.g. ECE)"
                    value={newDept}
                    onChange={(e) => setNewDept(e.target.value)}
                    style={inputStyle}
                  />
                  <input
                    type="number"
                    placeholder="Year"
                    value={newYear}
                    onChange={(e) => setNewYear(e.target.value)}
                    style={inputStyle}
                  />
                </div>
                <input
                  type="email"
                  placeholder="Optional: Lock to specific Gmail (leave blank for any)"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  style={inputStyle}
                />
                <Button
                  busy={creatingCode}
                  disabled={!newName.trim()}
                  onClick={() => void handleCreateCode()}
                >
                  Generate &amp; Copy Code
                </Button>
              </div>
            </GlassPanel>

            {codes.length === 0 ? (
              <div className="empty-state">
                <h3>No access codes generated yet</h3>
                <p>Create a one-time code above for a test alumnus.</p>
              </div>
            ) : (
              codes.map((item) => (
                <GlassPanel key={item.id} className="profile-section">
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: "8px",
                    }}
                  >
                    <div>
                      <p className="eyebrow">
                        {item.institutionCode} · {item.departmentName || "GEN"}{" "}
                        · {item.graduationYear} · {item.status.toUpperCase()}
                      </p>
                      <strong style={{ fontSize: "0.95rem" }}>
                        {item.expectedFullName}
                      </strong>
                      <div
                        style={{
                          fontFamily: "monospace",
                          fontSize: "0.9rem",
                          marginTop: "2px",
                          opacity: 0.9,
                        }}
                      >
                        {item.code}
                      </div>
                      {item.assignedEmail && (
                        <small style={{ opacity: 0.75 }}>
                          Locked to: {item.assignedEmail}
                        </small>
                      )}
                    </div>
                    <div style={{ display: "flex", gap: "6px" }}>
                      <Button
                        variant="secondary"
                        className="set-button--compact"
                        onClick={() => void handleCopyCode(item.code)}
                      >
                        <Icon name="copy" size={14} /> Copy
                      </Button>
                      {item.status === "active" && (
                        <Button
                          variant="ghost"
                          className="set-button--compact"
                          disabled={busyId === item.id}
                          onClick={() => void handleRevokeCode(item.id)}
                        >
                          Revoke
                        </Button>
                      )}
                    </div>
                  </div>
                </GlassPanel>
              ))
            )}
          </>
        ) : tab === "verifications" ? (
          verifications.length === 0 ? (
            <div className="empty-state">
              <h3>No pending verifications</h3>
              <p>All alumni verification requests have been reviewed.</p>
            </div>
          ) : (
            verifications.map((item) => (
              <GlassPanel key={item.id} className="profile-section">
                <div
                  style={{ display: "flex", gap: "10px", alignItems: "center" }}
                >
                  <Avatar
                    person={{
                      name: item.applicant?.full_name || "Applicant",
                      image: item.applicant?.avatar_url || "",
                    }}
                    size="md"
                  />
                  <div>
                    <strong>
                      {item.applicant?.full_name || "MSGI Applicant"}
                    </strong>
                    <div style={{ fontSize: "0.82rem", opacity: 0.8 }}>
                      {item.institution_email || "No institutional email"}
                      {item.graduation_year
                        ? ` · Class of ${item.graduation_year}`
                        : ""}
                    </div>
                  </div>
                </div>
                <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
                  <Button
                    variant="primary"
                    className="set-button--compact"
                    busy={busyId === item.id}
                    onClick={() =>
                      void handleReviewVerification(item.id, "approved")
                    }
                  >
                    <Icon name="check" size={14} /> Approve
                  </Button>
                  <Button
                    variant="secondary"
                    className="set-button--compact"
                    disabled={busyId === item.id}
                    onClick={() =>
                      void handleReviewVerification(item.id, "rejected")
                    }
                  >
                    <Icon name="close" size={14} /> Reject
                  </Button>
                </div>
              </GlassPanel>
            ))
          )
        ) : tab === "tickets" ? (
          tickets.length === 0 ? (
            <div className="empty-state">
              <h3>No support tickets</h3>
              <p>Incoming member support requests will appear here.</p>
            </div>
          ) : (
            tickets.map((ticket) => (
              <GlassPanel key={ticket.id} className="profile-section">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "8px",
                  }}
                >
                  <div>
                    <p className="eyebrow">
                      {ticket.ticketCode} ·{" "}
                      {ticket.status.replace("_", " ").toUpperCase()}
                    </p>
                    <h3 style={{ margin: "2px 0" }}>{ticket.subject}</h3>
                    <small style={{ opacity: 0.8 }}>
                      {ticket.contactName} · {ticket.category}
                    </small>
                  </div>
                  <Button
                    variant="secondary"
                    className="set-button--compact"
                    busy={busyId === ticket.id}
                    onClick={() => void openTicket(ticket)}
                  >
                    Open <Icon name="chevron" size={14} />
                  </Button>
                </div>
              </GlassPanel>
            ))
          )
        ) : reports.length === 0 ? (
          <div className="empty-state">
            <h3>No moderation reports</h3>
            <p>Flagged posts, profiles, or messages will appear here.</p>
          </div>
        ) : (
          reports.map((report) => (
            <GlassPanel key={report.id} className="profile-section">
              <p className="eyebrow">
                {report.targetType.toUpperCase()} ·{" "}
                {report.reason.toUpperCase()} ·{" "}
                {report.status.replace("_", " ").toUpperCase()}
              </p>
              <p style={{ margin: "6px 0", fontSize: "0.88rem" }}>
                {report.details || "No additional details provided."}
              </p>
              <small style={{ opacity: 0.75 }}>
                Reported by {report.reporterName}
              </small>
              {report.status === "pending" && (
                <div style={{ display: "flex", gap: "8px", marginTop: "10px" }}>
                  <Button
                    variant="primary"
                    className="set-button--compact"
                    busy={busyId === report.id}
                    onClick={() =>
                      void handleReviewReport(report.id, "action_taken")
                    }
                  >
                    Action Taken
                  </Button>
                  <Button
                    variant="secondary"
                    className="set-button--compact"
                    disabled={busyId === report.id}
                    onClick={() =>
                      void handleReviewReport(report.id, "dismissed")
                    }
                  >
                    Dismiss
                  </Button>
                </div>
              )}
            </GlassPanel>
          ))
        )}
      </div>
    </div>
  );
}
