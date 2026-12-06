"use client";

import { useState, useEffect } from "react";
import { useAuth } from "@/lib/auth/context";
import { getAdminDashboard, getManagerDashboard, getEmployeeDashboard } from "@/lib/api/dashboard";
import { Users, FolderKanban, Clock, AlertCircle, FileText, CheckCircle, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import Link from "next/link";

export default function DashboardPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [dashboardData, setDashboardData] = useState<any>(null);

  // Check roles helper
  const hasRole = (roleName: string) => {
    return user?.roles.some(r => r.name.toLowerCase() === roleName.toLowerCase()) || false;
  };

  const isAdminRole = () => {
    return (
      hasRole("System Admin") ||
      hasRole("Managing Director") ||
      hasRole("Operations Manager") ||
      hasRole("Technical Manager") ||
      hasRole("Admin")
    );
  };

  const isManagerRole = () => {
    return (
      hasRole("Project Manager") ||
      hasRole("Section Manager") ||
      hasRole("Assistant Section Manager") ||
      hasRole("Manager")
    );
  };

  useEffect(() => {
    if (!user) return;

    const fetchDashboard = async () => {
      setLoading(true);
      setError(null);
      try {
        let data;
        if (isAdminRole()) {
          data = await getAdminDashboard();
        } else if (isManagerRole()) {
          data = await getManagerDashboard();
        } else {
          data = await getEmployeeDashboard();
        }
        setDashboardData(data);
      } catch (err: any) {
        console.error("Dashboard load failed:", err);
        setError("Unable to load dashboard data. Please try again later.");
      } finally {
        setLoading(false);
      }
    };

    fetchDashboard();
  }, [user]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] space-y-4">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-brand-500 border-t-transparent" />
        <p className="text-sm text-muted-foreground animate-pulse">Loading operation analytics...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-6 text-center space-y-3 max-w-md mx-auto mt-12">
        <AlertCircle className="text-destructive h-10 w-10 mx-auto" />
        <h3 className="font-bold text-foreground">Failed to Load Dashboard</h3>
        <p className="text-sm text-muted-foreground">{error}</p>
      </div>
    );
  }

  // Render Admin Dashboard
  if (isAdminRole() && dashboardData) {
    const { kpis } = dashboardData;
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold text-foreground tracking-tight">Admin Console</h1>
          <p className="text-sm text-muted-foreground mt-1">Overview of active team members, projects, and quick shortcuts.</p>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { label: "Total Team Staff", value: kpis.total_employees ?? 0, icon: Users, color: "text-brand-400 bg-brand-500/10" },
            { label: "Active Projects", value: kpis.active_projects ?? 0, icon: FolderKanban, color: "text-emerald-400 bg-emerald-500/10" },
            { label: "System Status", value: "Online", icon: CheckCircle, color: "text-purple-400 bg-purple-500/10" },
          ].map((card, idx) => (
            <div key={idx} className="rounded-xl border border-border bg-card/60 backdrop-blur-md p-5 shadow-sm hover:shadow-md hover:translate-y-[-2px] transition-all duration-200 flex items-center justify-between">
              <div>
                <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">{card.label}</span>
                <div className="text-3xl font-bold text-foreground mt-1">{card.value}</div>
              </div>
              <div className={cn("h-11 w-11 rounded-lg flex items-center justify-center shrink-0", card.color)}>
                <card.icon className="h-5 w-5" />
              </div>
            </div>
          ))}
        </div>

        {/* Quick Actions */}
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-bold text-foreground">Quick Actions</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Link href="/projects" className="flex items-center justify-between p-4 rounded-lg border border-border bg-slate-500/5 hover:bg-slate-500/10 transition-colors">
              <div className="flex items-center gap-3">
                <FolderKanban className="text-brand-400 h-5 w-5" />
                <div>
                  <div className="text-xs font-bold">Projects Workspace</div>
                  <span className="text-[10px] text-muted-foreground">Upload files, match BBS &amp; send email</span>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground" />
            </Link>
            <Link href="/masters/employees" className="flex items-center justify-between p-4 rounded-lg border border-border bg-slate-500/5 hover:bg-slate-500/10 transition-colors">
              <div className="flex items-center gap-3">
                <Users className="text-emerald-400 h-5 w-5" />
                <div>
                  <div className="text-xs font-bold">Manage Employees</div>
                  <span className="text-[10px] text-muted-foreground">Add staff and assign project roles</span>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground" />
            </Link>
            <Link href="/admin/audit-logs" className="flex items-center justify-between p-4 rounded-lg border border-border bg-slate-500/5 hover:bg-slate-500/10 transition-colors">
              <div className="flex items-center gap-3">
                <FileText className="text-amber-400 h-5 w-5" />
                <div>
                  <div className="text-xs font-bold">Audit Trail Logs</div>
                  <span className="text-[10px] text-muted-foreground">Check user activity &amp; changes</span>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-muted-foreground" />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // Render Manager Dashboard
  if (isManagerRole() && dashboardData) {
    const { kpis, team_attendance_summary } = dashboardData;
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-3xl font-extrabold text-foreground tracking-tight">Manager Dashboard</h1>
          <p className="text-sm text-muted-foreground mt-1">Assigned team overview and quick project shortcuts.</p>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            { label: "Team Members", value: kpis.team_size ?? 0, icon: Users, color: "text-brand-400 bg-brand-500/10" },
            { label: "Assigned Projects", value: kpis.assigned_projects ?? 0, icon: FolderKanban, color: "text-emerald-400 bg-emerald-500/10" },
            { label: "Clocked-In Today", value: kpis.team_present_today ?? 0, icon: Clock, color: "text-purple-400 bg-purple-500/10" },
          ].map((card, idx) => (
            <div key={idx} className="rounded-xl border border-border bg-card/60 backdrop-blur-md p-5 shadow-sm hover:shadow-md transition-all duration-200 flex items-center justify-between">
              <div>
                <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">{card.label}</span>
                <div className="text-3xl font-bold text-foreground mt-1">{card.value}</div>
              </div>
              <div className={cn("h-11 w-11 rounded-lg flex items-center justify-center shrink-0", card.color)}>
                <card.icon className="h-5 w-5" />
              </div>
            </div>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Team Summary */}
          <div className="bg-card border border-border rounded-xl p-5 space-y-4 lg:col-span-2">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <CheckCircle className="text-emerald-400 h-5 w-5" />
              Team Overview
            </h3>
            <div className="flex items-center gap-6 py-4">
              <div className="h-24 w-24 rounded-full border-8 border-purple-500/10 border-t-purple-500 flex items-center justify-center">
                <span className="text-lg font-bold text-foreground">
                  {kpis.team_size > 0 ? Math.round((kpis.team_present_today / kpis.team_size) * 100) : 0}%
                </span>
              </div>
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-purple-500" />
                  <span className="text-xs text-muted-foreground">{team_attendance_summary?.present ?? 0} Active Today</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-3 w-3 rounded-full bg-slate-700" />
                  <span className="text-xs text-muted-foreground">{team_attendance_summary?.absent ?? 0} Offline</span>
                </div>
              </div>
            </div>
          </div>

          {/* Quick Links */}
          <div className="bg-card border border-border rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-bold text-foreground">Quick Shortcuts</h3>
            <div className="space-y-3">
              <Link href="/projects" className="flex items-center justify-between p-3 rounded-lg border border-border bg-slate-500/5 hover:bg-slate-500/10 transition-colors">
                <div>
                  <div className="text-xs font-bold">Open Projects</div>
                  <span className="text-[10px] text-muted-foreground">Upload files, match BBS &amp; send email</span>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
              </Link>
              <Link href="/masters/employees" className="flex items-center justify-between p-3 rounded-lg border border-border bg-slate-500/5 hover:bg-slate-500/10 transition-colors">
                <div>
                  <div className="text-xs font-bold">View Team Roster</div>
                  <span className="text-[10px] text-muted-foreground">Check assigned staff members</span>
                </div>
                <ArrowRight className="h-4 w-4 text-muted-foreground" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Render Employee Dashboard
  if (dashboardData) {
    const { today_attendance, assigned_projects } = dashboardData;
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold text-foreground tracking-tight">Welcome back, {user?.full_name}</h1>
            <p className="text-sm text-muted-foreground mt-1">Your assigned engineering projects for today.</p>
          </div>
          <div className="flex items-center gap-3 p-3 rounded-xl border border-border bg-card">
            <Clock className="text-brand-400 h-5 w-5" />
            <div>
              <div className="text-xs text-muted-foreground uppercase">Status</div>
              <div className="text-xs font-bold text-foreground">{today_attendance?.status || "Active"}</div>
            </div>
          </div>
        </div>

        {/* KPIs */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-xl border border-border bg-card p-5 shadow-sm flex items-center justify-between">
            <div>
              <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Assigned Projects</span>
              <div className="text-2xl font-bold text-foreground mt-1">{assigned_projects.length}</div>
            </div>
            <div className="h-10 w-10 rounded-lg flex items-center justify-center shrink-0 text-emerald-400 bg-emerald-500/10">
              <FolderKanban className="h-5 w-5" />
            </div>
          </div>
          <Link href="/projects" className="rounded-xl border border-border bg-card p-5 shadow-sm flex items-center justify-between hover:bg-slate-500/5 transition-colors">
            <div>
              <span className="text-xs text-muted-foreground font-semibold uppercase tracking-wider">Workspace</span>
              <div className="text-sm font-bold text-foreground mt-1">Open My Projects</div>
            </div>
            <ArrowRight className="h-5 w-5 text-brand-400" />
          </Link>
        </div>

        {/* Assigned Projects */}
        <div className="bg-card border border-border rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-bold text-foreground">Assigned Projects</h3>
          <div className="space-y-2">
            {assigned_projects.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground">No active project assignments.</div>
            ) : (
              assigned_projects.map((p: any, idx: number) => (
                <Link
                  key={idx}
                  href={`/projects/${p.project_id}`}
                  className="flex items-center justify-between p-3 rounded-lg bg-slate-500/5 border border-border hover:bg-slate-500/10 transition-colors"
                >
                  <div>
                    <div className="text-xs font-bold text-foreground">{p.project_name}</div>
                    <div className="text-[10px] text-muted-foreground mt-0.5">{p.project_code} • {p.role}</div>
                  </div>
                  <span className="text-[10px] font-bold bg-emerald-500/10 text-emerald-400 px-2 py-0.5 rounded border border-emerald-500/20">{p.allocation}%</span>
                </Link>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  return null;
}
