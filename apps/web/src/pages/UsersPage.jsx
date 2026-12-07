import StaffLinkCard from '@/components/erp/StaffLinkCard';
import React, { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet';
import {
  UserPlus,
  ShieldCheck,
  MoreHorizontal,
  KeyRound,
  Ban,
  CheckCircle2,
  Trash2,
  Lock,
  Loader2,
  Search,
  UserRound,
  Upload,
  RotateCcw,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import PortalLayout from '@/layouts/PortalLayout';
import pb from '@/lib/pocketbaseClient';
import { useAuth } from '@/context/AuthContext';
import { ROLES, roleLabel, STAFF_ROLE_KEYS } from '@/lib/permissions';
import { DEPARTMENTS, deptShort } from '@/lib/hr';
import { logActivity } from '@/lib/activity';
import { useToast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

function StatusBadge({ status }) {
  return status === 'suspended' ? (
    <Badge className="border-transparent bg-rose-100 text-rose-700 hover:bg-rose-100">Suspended</Badge>
  ) : (
    <Badge className="border-transparent bg-emerald-100 text-emerald-700 hover:bg-emerald-100">Active</Badge>
  );
}

function RoleBadge({ role }) {
  const isSuper = role === 'super_admin';
  return (
    <Badge
      variant="outline"
      className={isSuper ? 'border-primary/30 bg-accent text-primary' : 'text-muted-foreground'}
    >
      {isSuper && <ShieldCheck className="mr-1 h-3 w-3" />}
      {roleLabel(role)}
    </Badge>
  );
}

export default function UsersPage() {
  const { user: me } = useAuth();
  // Only the Super Admin sees the access switches (uploads and fleet).
  const viewerSuper = me?.role === 'super_admin';
  const { toast } = useToast();
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [roleTarget, setRoleTarget] = useState(null);

  const load = async () => {
    setLoading(true);
    try {
      const list = await pb.collection('users').getFullList({ sort: 'name' });
      setUsers(list.filter((u) => !['client', 'vendor'].includes(u.role)));
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  // Fleet module access (see server fleet/access.js). Admins always have it, so the switch is for other roles.
  const toggleFleet = async (u) => {
    const next = Number(u.can_manage_fleet) === 1 ? 0 : 1;
    try {
      await pb.collection('users').update(u.id, { can_manage_fleet: next });
      logActivity(next ? 'Allowed fleet access' : 'Removed fleet access', u.email);
      toast({ title: next ? 'Fleet access granted' : 'Fleet access removed', description: u.email });
      load();
    } catch (err) { toast({ title: 'Action failed', description: err.message, variant: 'destructive' }); }
  };

  const toggleUpload = async (u) => {
    const next = Number(u.can_upload_documents) === 1 ? 0 : 1;
    try {
      await pb.collection('users').update(u.id, { can_upload_documents: next });
      logActivity(next ? 'Allowed document uploads' : 'Removed document uploads', u.email);
      toast({ title: next ? 'Can now upload documents' : 'Can no longer upload documents', description: u.email });
      load();
    } catch (err) { toast({ title: 'Action failed', description: err.message, variant: 'destructive' }); }
  };

  const askProfileAgain = async (u) => {
    if (!window.confirm(`Ask ${u.name || u.email} to review and resubmit their profile? They will only see their profile page until they do.`)) return;
    try {
      await pb.collection('users').update(u.id, { profile_completed: 0 });
      toast({ title: 'Profile requested', description: `${u.email} will see their profile page at next sign-in.` });
      load();
    } catch (err) { toast({ title: 'Action failed', description: err.message, variant: 'destructive' }); }
  };

  const toggleSuspend = async (u) => {
    const next = u.status === 'suspended' ? 'active' : 'suspended';
    try {
      await pb.collection('users').update(u.id, { status: next });
      logActivity(next === 'suspended' ? 'Suspended user' : 'Reactivated user', u.email);
      toast({ title: next === 'suspended' ? 'User suspended' : 'User reactivated', description: u.email });
      load();
    } catch (err) {
      toast({ title: 'Action failed', description: err.message, variant: 'destructive' });
    }
  };

  const filtered = users.filter((u) => {
    const q = query.toLowerCase();
    return !q || u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q);
  });

  return (
    <PortalLayout title="User Management" subtitle="Provision and control portal accounts">
      <Helmet>
        <title>User Management | RUNHTec Business Portal</title>
        <meta name="description" content="Create, suspend, reset and manage RUNHTec portal user accounts and roles. Super Administrator only." />
      </Helmet>

      <StaffLinkCard />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name or email"
            className="pl-9"
          />
        </div>
        <Button onClick={() => setCreateOpen(true)}>
          <UserPlus className="mr-2 h-4 w-4" /> Add user
        </Button>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary/50 text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-5 py-3 font-semibold">User</th>
                <th className="px-5 py-3 font-semibold">Role</th>
                <th className="px-5 py-3 font-semibold">Status</th>
                <th className="px-5 py-3 font-semibold">Job title</th>
                <th className="px-5 py-3 font-semibold">Department</th>
                <th className="px-5 py-3 font-semibold">Profile</th>
                <th className="px-5 py-3 font-semibold">Uploads</th>
                <th className="px-5 py-3 font-semibold">Fleet</th>
                <th className="px-5 py-3 text-right font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-5 py-4" colSpan={8}>
                      <div className="h-5 w-full animate-pulse rounded bg-secondary" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-muted-foreground">
                    No users match your search.
                  </td>
                </tr>
              ) : (
                filtered.map((u) => {
                  const isSuper = u.role === 'super_admin';
                  const isSelf = u.id === me?.id;
                  return (
                    <tr key={u.id} className="transition-colors hover:bg-secondary/30">
                      <td className="px-5 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                            {(u.name || u.email).slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">
                              {u.name || '—'} {isSelf && <span className="text-xs text-muted-foreground">(you)</span>}
                            </p>
                            <p className="truncate text-xs text-muted-foreground">{u.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3.5"><RoleBadge role={u.role} /></td>
                      <td className="px-5 py-3.5"><StatusBadge status={u.status} /></td>
                      <td className="px-5 py-3.5 text-muted-foreground">{u.job_title || '—'}</td>
                      <td className="px-5 py-3.5 text-muted-foreground">{u.department ? deptShort(u.department) : '—'}</td>
                      <td className="px-5 py-3.5">
                        {isSuper ? <span className="text-xs text-muted-foreground">—</span> : (
                          <Link to={`/users/${u.id}/profile`} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold hover:underline ${Number(u.profile_completed) === 1 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-800'}`}>
                            <UserRound className="h-3.5 w-3.5" /> {Number(u.profile_completed) === 1 ? 'Complete' : 'Pending'}
                          </Link>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {u.role === 'super_admin' || u.role === 'admin' ? <span className="text-xs text-muted-foreground">Always</span> : !viewerSuper ? <span className="text-xs text-muted-foreground">—</span> : (
                          <button onClick={() => toggleUpload(u)} role="switch" aria-checked={Number(u.can_upload_documents) === 1} aria-label={`Document uploads for ${u.email}`}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${Number(u.can_upload_documents) === 1 ? 'bg-primary' : 'bg-slate-300'}`}>
                            <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${Number(u.can_upload_documents) === 1 ? 'translate-x-5' : 'translate-x-0.5'}`} />
                          </button>
                        )}
                      </td>
                      <td className="px-5 py-3.5">
                        {u.role === 'super_admin' || u.role === 'admin' ? <span className="text-xs text-muted-foreground">Always</span> : !viewerSuper ? <span className="text-xs text-muted-foreground">—</span> : (
                          <button onClick={() => toggleFleet(u)} role="switch" aria-checked={Number(u.can_manage_fleet) === 1} aria-label={`Fleet access for ${u.email}`}
                            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${Number(u.can_manage_fleet) === 1 ? 'bg-primary' : 'bg-slate-300'}`}>
                            <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${Number(u.can_manage_fleet) === 1 ? 'translate-x-5' : 'translate-x-0.5'}`} />
                          </button>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        {isSelf ? (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Lock className="h-3.5 w-3.5" /> You
                          </span>
                        ) : (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <button className="rounded-md p-1.5 hover:bg-secondary">
                                <MoreHorizontal className="h-4 w-4" />
                              </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-48">
                              <DropdownMenuItem asChild>
                                <Link to={`/users/${u.id}/profile`}><UserRound className="mr-2 h-4 w-4" /> View profile &amp; documents</Link>
                              </DropdownMenuItem>
                              {viewerSuper && (
                                <DropdownMenuItem onClick={() => toggleUpload(u)}>
                                  <Upload className="mr-2 h-4 w-4" /> {Number(u.can_upload_documents) === 1 ? 'Stop document uploads' : 'Allow document uploads'}
                                </DropdownMenuItem>
                              )}
                              {Number(u.profile_completed) === 1 && (
                                <DropdownMenuItem onClick={() => askProfileAgain(u)}>
                                  <RotateCcw className="mr-2 h-4 w-4" /> Ask to update profile
                                </DropdownMenuItem>
                              )}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => setRoleTarget(u)}>
                                <ShieldCheck className="mr-2 h-4 w-4" /> Change role
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setResetTarget(u)}>
                                <KeyRound className="mr-2 h-4 w-4" /> Reset password
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => toggleSuspend(u)}>
                                {u.status === 'suspended' ? (
                                  <><CheckCircle2 className="mr-2 h-4 w-4" /> Reactivate</>
                                ) : (
                                  <><Ban className="mr-2 h-4 w-4" /> Suspend</>
                                )}
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => setDeleteTarget(u)}
                                className="text-destructive focus:text-destructive"
                              >
                                <Trash2 className="mr-2 h-4 w-4" /> Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        You can change or delete any account except your own, so the portal always keeps at least one Super Administrator.
      </p>

      <CreateUserDialog open={createOpen} onOpenChange={setCreateOpen} onCreated={load} />
      <ChangeRoleDialog target={roleTarget} onClose={() => setRoleTarget(null)} onChanged={load} />
      <ResetPasswordDialog target={resetTarget} onClose={() => setResetTarget(null)} />
      <DeleteUserDialog target={deleteTarget} onClose={() => setDeleteTarget(null)} onDeleted={load} />
    </PortalLayout>
  );
}

function ChangeRoleDialog({ target, onClose, onChanged }) {
  const { toast } = useToast();
  const [role, setRole] = useState('sales');
  const [saving, setSaving] = useState(false);

  useEffect(() => { if (target) setRole(target.role); }, [target]);

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await pb.collection('users').update(target.id, { role });
      logActivity('Changed role', `${target.email} -> ${roleLabel(role)}`);
      toast({ title: 'Role updated', description: `${target.email} is now ${roleLabel(role)}` });
      onChanged();
      onClose();
    } catch (err) {
      toast({ title: 'Could not change role', description: err.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={(v) => { if (!v && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Change role</DialogTitle>
          <DialogDescription>Update what {target?.email} can access in the portal.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label>Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {Object.values(ROLES).filter((r) => STAFF_ROLE_KEYS.includes(r.key)).map((r) => (
                  <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{ROLES[role]?.description}</p>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Save role'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function GeneratedPassword({ email, password }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(`RUNHTec sign-in. Email: ${email} Password: ${password}`); setCopied(true); } catch { setCopied(false); }
  };
  return (
    <div className="space-y-3 rounded-md border border-border bg-muted/40 p-4 text-sm">
      <p><span className="text-muted-foreground">Email:</span> <strong className="break-all">{email}</strong></p>
      <p><span className="text-muted-foreground">Password:</span> <strong className="select-all font-mono text-base">{password || '(not returned, use Reset password)'}</strong></p>
      {password && <Button type="button" variant="outline" size="sm" onClick={copy}>{copied ? 'Copied' : 'Copy sign-in details'}</Button>}
    </div>
  );
}

function CreateUserDialog({ open, onOpenChange, onCreated }) {
  const { toast } = useToast();
  const empty = { name: '', email: '', job_title: '', department: 'administration', role: 'sales', can_upload_documents: false };
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [issued, setIssued] = useState(null);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await pb.collection('users').create({
        name: form.name,
        email: form.email.trim(),
        job_title: form.job_title,
        department: form.department,
        role: form.role,
        can_upload_documents: form.can_upload_documents ? 1 : 0,
        profile_completed: 0,
        status: 'active',
        verified: true,
      });
      logActivity('Created user', `${form.email} (${roleLabel(form.role)})`);
      toast({ title: 'User created', description: form.email });
      setIssued({ email: form.email.trim(), password: res.generated_password });
      setForm(empty);
      onCreated();
    } catch (err) {
      const data = err?.response?.data || {};
      if (data.email) setError('That email is already in use or invalid.');
      else setError(err.message || 'Could not create user.');
    } finally {
      setSaving(false);
    }
  };

  const close = () => { setIssued(null); setError(''); onOpenChange(false); };

  if (issued) {
    return (
      <Dialog open={open} onOpenChange={(v) => { if (!v) close(); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Temporary password created</DialogTitle>
            <DialogDescription>Give this to {issued.email} now. It is shown only once and works for 72 hours. They should change it from Forgot password after signing in.</DialogDescription>
          </DialogHeader>
          <GeneratedPassword email={issued.email} password={issued.password} />
          <DialogFooter>
            <Button type="button" onClick={close}>Done</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!saving) { onOpenChange(v); setError(''); } }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a new user</DialogTitle>
          <DialogDescription>When they first sign in, they will be asked to complete their profile (photo, ID, transcripts, certificates). Their pages open once it is done.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          {error && (
            <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>
          )}
          <div className="space-y-2">
            <Label htmlFor="c-name">Full name</Label>
            <Input id="c-name" required value={form.name} onChange={set('name')} placeholder="e.g. Aline Uwase" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="c-email">Email</Label>
            <Input id="c-email" type="email" required value={form.email} onChange={set('email')} placeholder="user@runhteccontractors.si" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="c-title">Job title</Label>
              <Input id="c-title" value={form.job_title} onChange={set('job_title')} placeholder="Operations Lead" />
            </div>
            <div className="space-y-2">
              <Label>Role</Label>
              <Select value={form.role} onValueChange={(v) => setForm((f) => ({ ...f, role: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.values(ROLES).filter((r) => STAFF_ROLE_KEYS.includes(r.key)).map((r) => (
                    <SelectItem key={r.key} value={r.key}>{r.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="c-dept">Department</Label>
            <select id="c-dept" value={form.department} onChange={set('department')} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              {DEPARTMENTS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
            </select>
          </div>
          <label className="flex items-start gap-2 rounded-md border border-border p-3 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4" checked={form.can_upload_documents} onChange={(e) => setForm((f) => ({ ...f, can_upload_documents: e.target.checked }))} />
            <span><span className="font-medium">Can upload documents</span><span className="block text-xs text-muted-foreground">Project and client documents. You can change this later. Everyone can still upload their own profile ID and certificates.</span></span>
          </label>
          <p className="text-xs text-muted-foreground">A temporary password is generated automatically when you create the user.</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancel</Button>
            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Create user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({ target, onClose }) {
  const { toast } = useToast();
  const [issued, setIssued] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setIssued(null); setError(''); }, [target]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const res = await pb.collection('users').update(target.id, { generate_password: true });
      logActivity('Reset password', target.email);
      toast({ title: 'New password created', description: target.email });
      setIssued({ email: target.email, password: res.generated_password });
    } catch (err) {
      setError(err.message || 'Could not reset password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={(v) => { if (!v && !saving) onClose(); }}>
      <DialogContent className="sm:max-w-sm">
        {issued ? (
          <>
            <DialogHeader>
              <DialogTitle>New temporary password</DialogTitle>
              <DialogDescription>Give this to {issued.email} now. It is shown only once and works for 72 hours. Their old password no longer works.</DialogDescription>
            </DialogHeader>
            <GeneratedPassword email={issued.email} password={issued.password} />
            <DialogFooter>
              <Button type="button" onClick={onClose}>Done</Button>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Reset password</DialogTitle>
              <DialogDescription>Create a new temporary password for {target?.email}. Their old password stops working straight away.</DialogDescription>
            </DialogHeader>
            <form onSubmit={submit} className="space-y-4">
              {error && <p className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
                <Button type="submit" disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Generate password'}
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DeleteUserDialog({ target, onClose, onDeleted }) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);

  const confirm = async () => {
    setSaving(true);
    try {
      await pb.collection('users').delete(target.id);
      logActivity('Deleted user', target.email);
      toast({ title: 'User deleted', description: target.email });
      onDeleted();
      onClose();
    } catch (err) {
      toast({ title: 'Delete failed', description: err.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <AlertDialog open={Boolean(target)} onOpenChange={(v) => { if (!v && !saving) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this user?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently removes <span className="font-medium text-foreground">{target?.email}</span> and
            revokes their access. This action cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={saving}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            onClick={(e) => { e.preventDefault(); confirm(); }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            disabled={saving}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Delete user'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
