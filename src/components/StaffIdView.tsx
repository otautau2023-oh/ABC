import { useState } from 'react';
import { UserCheck, Clock, ShieldCheck, KeyRound } from 'lucide-react';
import { usePub } from '../context/PubContext';
import { StaffMember } from '../types/pub';
import { getNzDateTimeString } from '../data/menu';
import { apiFetch } from '../lib/apiClient';

export function StaffIdView() {
  const {
    staff,
    activeStaffName,
    shiftLog,
    tabs,
    payments,
    switchActiveStaff,
    showToast,
  } = usePub();

  const [manualName, setManualName] = useState('');
  const [pinTarget, setPinTarget] = useState<StaffMember | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [verifying, setVerifying] = useState(false);

  const activeStaffRecord = staff.find(
    (s) => s.name.toLowerCase() === activeStaffName.toLowerCase()
  );

  const activeTabsByOperator = tabs.filter(
    (t) => (t.status === 'open' || t.status === 'held') && t.staffName === activeStaffName
  ).length;

  const salesByOperator = payments.filter((p) => p.staffName === activeStaffName).length;

  const handleSelectStaff = (member: StaffMember) => {
    setPinError('');
    if (member.pinCodeHash) {
      setPinTarget(member);
      setPinInput('');
      return;
    }
    switchActiveStaff(member.name, member.role.replace('_', ' '));
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinTarget || !pinTarget.pinCodeHash) return;
    setVerifying(true);
    setPinError('');
    try {
      const res = await apiFetch('/api/staff/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pin: pinInput.trim(),
          pinCodeHash: pinTarget.pinCodeHash,
        }),
      });
      const data = await res.json();
      if (data.valid) {
        switchActiveStaff(pinTarget.name, pinTarget.role.replace('_', ' '));
        setPinTarget(null);
        setPinInput('');
      } else {
        setPinError('Incorrect PIN. Please try again.');
      }
    } catch {
      setPinError('Could not verify PIN with server.');
    } finally {
      setVerifying(false);
    }
  };

  const handleManualSwitch = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualName.trim();
    if (!trimmed) {
      showToast('Enter your name to set the active staff ID.');
      return;
    }
    switchActiveStaff(trimmed, 'on shift');
    setManualName('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl md:text-4xl font-bold text-[#1A1E1D]">
            Staff ID &amp; Active Operator
          </h1>
          <p className="text-sm text-[#5B615E]">
            Choose who is currently using the app. Every order, tab, kitchen docket, voucher, and GST receipt is stamped with this staff name.
          </p>
        </div>
      </div>

      {/* Current Operator Banner */}
      <section className="rounded-xl border border-[#143A32] bg-[#143A32] p-6 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/15 text-[#E5C287] shrink-0">
            <UserCheck className="h-7 w-7" />
          </div>
          <div>
            <p className="text-xs font-medium tracking-wide text-[#E5C287]">Currently using this POS</p>
            <h2 className="font-display text-3xl font-bold leading-tight">{activeStaffName}</h2>
            <p className="text-xs text-white/75 mt-0.5">
              {activeStaffRecord ? activeStaffRecord.role.replace('_', ' ') : 'On-shift operator'}
              {' · '}
              {activeTabsByOperator} open tab{activeTabsByOperator === 1 ? '' : 's'}
              {' · '}
              {salesByOperator} settled sale{salesByOperator === 1 ? '' : 's'}
            </p>
          </div>
        </div>
        <div className="text-xs font-mono text-white/80 sm:text-right">
          {getNzDateTimeString()}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Staff Roster + Manual Name Entry */}
        <div className="lg:col-span-7 space-y-5">
          <div>
            <h2 className="mb-3 text-base font-semibold text-[#1A1E1D]">
              Switch Active Staff Member
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {staff
                .filter((m) => m.active)
                .map((member) => {
                  const isCurrent =
                    member.name.toLowerCase() === activeStaffName.toLowerCase();
                  return (
                    <button
                      key={member.id}
                      type="button"
                      onClick={() => handleSelectStaff(member)}
                      className={`flex items-center justify-between rounded-xl border p-4 text-left transition-colors cursor-pointer ${
                        isCurrent
                          ? 'border-[#143A32] bg-[#143A32]/5'
                          : 'border-[#D9D5C9] bg-white hover:bg-[#F6F5F1]'
                      }`}
                    >
                      <div>
                        <p className="text-sm font-semibold text-[#1A1E1D]">{member.name}</p>
                        <p className="text-xs text-[#5B615E] capitalize">
                          {member.role.replace('_', ' ')}
                          {member.pinCodeHash ? ' · PIN required' : ''}
                        </p>
                      </div>
                      {isCurrent ? (
                        <span className="text-xs font-semibold text-[#143A32] inline-flex items-center gap-1">
                          <ShieldCheck className="h-4 w-4" />
                          Active
                        </span>
                      ) : member.pinCodeHash ? (
                        <KeyRound className="h-4 w-4 text-[#5B615E]" />
                      ) : (
                        <span className="text-xs font-medium text-[#5B615E]">Select</span>
                      )}
                    </button>
                  );
                })}
            </div>
          </div>

          {/* Inline PIN Verification Modal/Box */}
          {pinTarget && (
            <form
              onSubmit={handleVerifyPin}
              className="rounded-xl border border-[#B87A2A] bg-[#FFFDF8] p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold text-[#1A1E1D]">
                  Enter PIN for {pinTarget.name}
                </p>
                <button
                  type="button"
                  onClick={() => setPinTarget(null)}
                  className="text-xs text-[#5B615E] hover:text-[#1A1E1D] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
              <div className="flex gap-2">
                <input
                  type="password"
                  inputMode="numeric"
                  autoFocus
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  placeholder="4–6 digit staff PIN"
                  className="flex-1 rounded-md border border-[#D9D5C9] bg-white px-3 py-2 font-mono text-base"
                />
                <button
                  type="submit"
                  disabled={verifying}
                  className="rounded-md bg-[#143A32] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0E2B25] disabled:opacity-50 cursor-pointer"
                >
                  {verifying ? 'Checking...' : 'Sign On'}
                </button>
              </div>
              {pinError && <p className="text-xs font-medium text-red-700">{pinError}</p>}
            </form>
          )}

          {/* Quick Name Entry for Casual / Shift Staff */}
          <form
            onSubmit={handleManualSwitch}
            className="rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-3"
          >
            <div>
              <h2 className="text-base font-semibold text-[#1A1E1D]">
                Enter Staff Name Manually
              </h2>
              <p className="text-xs text-[#5B615E]">
                Handy for casual shift staff or covering bartenders. This name will appear on dockets and receipts.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={manualName}
                onChange={(e) => setManualName(e.target.value)}
                placeholder="e.g. Sarah, Jake, Emma"
                className="flex-1 rounded-md border border-[#D9D5C9] px-3 py-2 text-sm"
              />
              <button
                type="submit"
                className="rounded-md bg-[#B87A2A] px-5 py-2 text-sm font-semibold text-white hover:bg-[#9C6520] cursor-pointer whitespace-nowrap"
              >
                Use This Staff ID
              </button>
            </div>
          </form>
        </div>

        {/* Right: Shift Handover Log */}
        <aside className="lg:col-span-5 rounded-xl border border-[#D9D5C9] bg-white p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#143A32]" />
            <h2 className="text-base font-semibold text-[#1A1E1D]">
              Shift Sign-On Log
            </h2>
          </div>

          {shiftLog.length === 0 ? (
            <p className="py-6 text-center text-sm text-[#5B615E]">
              No staff switches logged yet today. Select a staff member or enter a name on the left.
            </p>
          ) : (
            <ul className="divide-y divide-[#ECEAE3] max-h-[360px] overflow-y-auto">
              {shiftLog.map((entry) => (
                <li key={entry.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                  <div>
                    <p className="font-medium text-[#1A1E1D]">{entry.staffName}</p>
                    <p className="text-xs text-[#5B615E] capitalize">
                      {entry.action === 'clock_in' ? 'Clocked in' : 'Took over POS'} · {entry.staffRole}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-[#5B615E] whitespace-nowrap">
                    {getNzDateTimeString(new Date(entry.atIso))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
