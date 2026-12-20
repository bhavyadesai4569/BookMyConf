"use client";

import { FormEvent, useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";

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

interface Booking {
  id: number;
  room_id: number;
  start_time: string;
  end_time: string;
  attendee_count: number;
  purpose: string;
  status: string;
}

// Helper to get tomorrow's date in YYYY-MM-DD format (local time)
function getDefaultDate() {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const y = tomorrow.getFullYear();
  const m = String(tomorrow.getMonth() + 1).padStart(2, "0");
  const d = String(tomorrow.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// Format ISO timestamp to readable IST time (e.g., "10:00 AM")
function formatTimeIST(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

export default function HomePage() {
  const [rooms, setRooms] = useState<Room[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  const [date, setDate] = useState<string>("");
  const [bookings, setBookings] = useState<Booking[]>([]);

  // Form state
  const [startTime, setStartTime] = useState("10:00");
  const [endTime, setEndTime] = useState("11:00");
  const [attendees, setAttendees] = useState(4);
  const [purpose, setPurpose] = useState("");
  const [notes, setNotes] = useState("");

  // UI feedback state
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // 0. Set the default date in the browser (avoids the Next.js prerender error)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDate(getDefaultDate());
  }, []);

  // 1. Load rooms once on page mount
  useEffect(() => {
    fetch(`${API_URL}/rooms`)
      .then((res) => res.json())
      .then((data: Room[]) => {
        setRooms(data);
        if (data.length > 0) setSelectedRoomId(data[0].id);
      })
      .catch(() => setMessage({ type: "error", text: "Could not reach backend API." }));
  }, []);

  // 2. Load bookings whenever the selected room or date changes
  const fetchBookings = () => {
    if (!selectedRoomId || !date) return;
    fetch(`${API_URL}/rooms/${selectedRoomId}/bookings?date=${date}`)
      .then((res) => res.json())
      .then((data: Booking[]) => setBookings(data))
      .catch(() => setBookings([]));
  };

  useEffect(() => {
    fetchBookings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoomId, date]);

  // 3. Submit a new booking to POST /bookings
  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedRoomId) return;

    setLoading(true);
    setMessage(null);

    try {
      const res = await fetch(`${API_URL}/bookings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          room_id: selectedRoomId,
          start_time: `${date}T${startTime}:00+05:30`,
          end_time: `${date}T${endTime}:00+05:30`,
          attendee_count: Number(attendees),
          purpose,
          notes: notes || null,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        // FastAPI returns either a string detail or a Pydantic validation list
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
        fetchBookings(); // Refresh the list right away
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
        <header>
          <h1 className="text-3xl font-bold tracking-tight">BookMyConf</h1>
          <p className="text-slate-600">Select a room and time slot to book (IST).</p>
        </header>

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
            <h2 className="text-xl font-semibold mb-4">
              Booked Slots on {date}
            </h2>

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
                      <p className="font-medium text-sm">{b.purpose}</p>
                      <p className="text-xs text-slate-600">
                        {formatTimeIST(b.start_time)} – {formatTimeIST(b.end_time)} ·{" "}
                        {b.attendee_count} attendees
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