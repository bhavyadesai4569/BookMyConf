"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";
import RoleGuard from "@/components/RoleGuard";
import { API_URL, AuthUser, UserRole } from "@/lib/auth";

const ALLOWED_ROLES: UserRole[] = ["employee", "delegate", "admin"];

interface Room {
  id: number;
  name: string;
  description: string | null;
  capacity: number;
  location: string | null;
  opening_time: string;
  closing_time: string;
  requires_approval: boolean;
}

interface BookingSlot {
  id: number;
  room_id: number;
  start_time: string;
  end_time: string;
  attendee_count: number | null;
  purpose: string;
  status: string;
  is_mine: boolean;
}

function getDefaultDate() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const y = tomorrow.getFullYear();
  const m = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const d = String(tomorrow.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatTimeIST(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

function BookingWorkspace({
  user,
  csrfToken,
}: {
  user: AuthUser;
  csrfToken: string;
}) {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  const [date, setDate] = useState<string>("");
  const [bookings, setBookings] = useState<BookingSlot[]>([]);

  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [attendees, setAttendees] = useState(4);
  const [purpose, setPurpose] = useState("");
  const [notes, setNotes] = useState("");

  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDate(getDefaultDate());
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(`${API_URL}/rooms`, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error("Failed to load rooms.");
        return (await res.json()) as Room[];
      })
      .then((data) => {
        if (cancelled) return;
        setRooms(data);
        if (data.length > 0) setSelectedRoomId(data[0].id);
      })
      .catch(() => {
        if (!cancelled) {
          setMessage({ type: "error", text: "Could not load rooms from backend API." });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const fetchBookings = useCallback(() => {
    if (!selectedRoomId || !date) return;
    fetch(`${API_URL}/rooms/${selectedRoomId}/bookings?date=${date}`, {
      credentials: "include",
    })
      .then(async (res) => {
        if (!res.ok) return [] as BookingSlot[];
        return (await res.json()) as BookingSlot[];
      })
      .then((data) => setBookings(data))
      .catch(() => setBookings([]));
  }, [selectedRoomId, date]);

  useEffect(() => {
    fetchBookings();
  }, [fetchBookings]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedRoomId) return;

    setLoading(true);
    setMessage(null);

    try {
      const res = await fetch(`${API_URL}/bookings`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": csrfToken,
        },
        body: JSON.stringify({
          room_id: selectedRoomId,
          start_time: `${date}T${startTime}:00+05:30`,
          end_time: `${date}T${endTime}:00+05:30`,
          attendee_count: Number(attendees),
          purpose,
          notes: notes || null,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const errText =
          typeof data.detail === "string"
            ? data.detail
            : data.detail?.[0]?.msg || "Booking failed.";
        setMessage({ type: "error", text: errText });
      } else {
        setMessage({
          type: "success",
          text: `Booked! Status: ${data.status.replace("_", " ").toUpperCase()}`,
        });
        setPurpose("");
        setNotes("");
        fetchBookings();
      }
    } catch {
      setMessage({ type: "error", text: "Network error while creating booking." });
    } finally {
      setLoading(false);
    }
  };

  const selectedRoom = rooms.find((r) => r.id === selectedRoomId);

  return (
    <main className="min-h-screen bg-slate-50 text-slate-900 p-6 md:p-10">
      <div className="max-w-5xl mx-auto space-y-6">
        <AppHeader user={user} csrfToken={csrfToken} />

        <div>
          <h1 className="text-2xl font-bold tracking-tight">Conference Room Booking</h1>
          <p className="text-slate-600 text-sm">
            Select a room and time slot to book (IST).
          </p>
        </div>

        {/* Room Picker Cards */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {rooms.map((room) => {
            const active = room.id === selectedRoomId;
            return (
              <button
                key={room.id}
                onClick={() => setSelectedRoomId(room.id)}
                className={`text-left p-4 rounded-xl border transition ${
                  active
                    ? "bg-blue-50 border-blue-600 ring-2 ring-blue-600/20"
                    : "bg-white border-slate-200 hover:border-slate-400"
                }`}
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-semibold text-lg">{room.name}</h2>
                  {room.requires_approval && (
                    <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded-full">
                      Approval req.
                    </span>
                  )}
                </div>
                <p className="text-sm text-slate-600 mt-1">{room.description}</p>
                <p className="text-xs text-slate-500 mt-2">
                  {room.location} · Capacity: {room.capacity} ·{" "}
                  {room.opening_time.slice(0, 5)}–{room.closing_time.slice(0, 5)}
                </p>
              </button>
            );
          })}
        </section>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Booking Form */}
          <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
            <h2 className="text-xl font-semibold mb-4">
              Book {selectedRoom?.name ?? "a Room"}
            </h2>

            {message && (
              <div
                className={`mb-4 p-3 rounded-lg text-sm ${
                  message.type === "success"
                    ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                    : "bg-red-50 text-red-800 border border-red-200"
                }`}
              >
                {message.text}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-sm font-medium mb-1">Date</label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium mb-1">Start (IST)</label>
                  <input
                    type="time"
                    step={900}
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2"
                    required
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium mb-1">End (IST)</label>
                  <input
                    type="time"
                    step={900}
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Attendees</label>
                <input
                  type="number"
                  min={1}
                  value={attendees}
                  onChange={(e) => setAttendees(Number(e.target.value))}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Purpose</label>
                <input
                  type="text"
                  placeholder="e.g., Sprint Planning"
                  value={purpose}
                  onChange={(e) => setPurpose(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                  required
                />
              </div>

              <div>
                <label className="block text-sm font-medium mb-1">Notes (optional)</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>

              <button
                type="submit"
                disabled={loading || !selectedRoomId}
                className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-medium py-2.5 rounded-lg transition"
              >
                {loading ? "Booking..." : "Book Slot"}
              </button>
            </form>
          </section>

          {/* Existing Bookings for Selected Room & Date */}
          <section className="bg-white p-6 rounded-xl border border-slate-200 shadow-sm">
            <h2 className="text-xl font-semibold mb-4">Booked Slots on {date}</h2>

            {bookings.length === 0 ? (
              <p className="text-sm text-slate-500">
                No bookings yet for this room on {date}. All hours are free!
              </p>
            ) : (
              <ul className="space-y-3">
                {bookings.map((b) => (
                  <li
                    key={b.id}
                    className="p-3 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between"
                  >
                    <div>
                      <p className="font-medium text-sm">
                        {b.purpose}
                        {b.is_mine && (
                          <span className="ml-2 text-xs text-blue-700 font-normal">
                            (Yours)
                          </span>
                        )}
                      </p>
                      <p className="text-xs text-slate-600">
                        {formatTimeIST(b.start_time)} – {formatTimeIST(b.end_time)}
                        {b.attendee_count !== null ? ` · ${b.attendee_count} attendees` : ""}
                      </p>
                    </div>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                        b.status === "confirmed"
                          ? "bg-emerald-100 text-emerald-800"
                          : "bg-amber-100 text-amber-800"
                      }`}
                    >
                      {b.status.replace("_", " ")}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}

export default function HomePage() {
  return (
    <RoleGuard allowedRoles={ALLOWED_ROLES}>
      {({ user, csrf_token }) => (
        <BookingWorkspace user={user} csrfToken={csrf_token} />
      )}
    </RoleGuard>
  );
}
