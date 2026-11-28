import React, { useState } from 'react';
import { Check, Loader2, LocateFixed, ShieldCheck } from 'lucide-react';
import { updateVolunteerProfile } from '../../services/volunteerApi';

const SKILL_OPTIONS = [
  { id: 'water_rescue', label: 'Water Rescue' },
  { id: 'first_aid', label: 'First Aid' },
  { id: 'boat_operation', label: 'Boat Operation' },
  { id: 'driving', label: 'Driving' },
  { id: 'medical_assistance', label: 'Medical Assistance' },
  { id: 'fire_response', label: 'Fire Response' },
  { id: 'search_and_rescue', label: 'Search and Rescue' },
];

const EQUIPMENT_OPTIONS = [
  'boat',
  'rescue_boat',
  'vehicle',
  'medical',
  'food',
  'water',
  'shelter',
  'fire_suppression',
];

const CAPACITY_FIELDS = [
  { key: 'rescue', label: 'People capacity' },
  { key: 'boat', label: 'Boat capacity' },
  { key: 'vehicle', label: 'Vehicle capacity' },
  { key: 'medical', label: 'Medical kits' },
  { key: 'food', label: 'Food packs' },
  { key: 'water', label: 'Water supplies' },
];

const VolunteerProfileEditor = ({ volunteer, onSaved, onLogout, onSwitchToVictim }) => {
  const [name, setName] = useState(volunteer?.name || '');
  const [phone, setPhone] = useState(volunteer?.phone || '');
  const [skills, setSkills] = useState(volunteer?.skills || []);
  const [equipment, setEquipment] = useState(volunteer?.equipment || []);
  const [capacityInputs, setCapacityInputs] = useState(() => {
    const init = {};
    if (volunteer?.declaredCapacity) {
      for (const [k, v] of Object.entries(volunteer.declaredCapacity)) {
        init[k] = String(v);
      }
    }
    return init;
  });

  const coords = volunteer?.location?.coordinates || [];
  const [latitude, setLatitude] = useState(
    typeof coords[1] === 'number' ? String(coords[1]) : '',
  );
  const [longitude, setLongitude] = useState(
    typeof coords[0] === 'number' ? String(coords[0]) : '',
  );
  const [locationText, setLocationText] = useState(volunteer?.locationText || '');

  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const toggleItem = (setter, item) => {
    setter((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item],
    );
  };

  const handleUseGps = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is unavailable in this browser.');
      return;
    }
    setLocating(true);
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setLocating(false);
      },
      () => {
        setError('Location permission denied. Enter coordinates manually.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleSave = async (event) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);

    try {
      const declaredCapacity = {};
      for (const [k, v] of Object.entries(capacityInputs)) {
        if (v !== '' && v !== undefined) {
          const num = Number(v);
          if (Number.isFinite(num) && num >= 0) declaredCapacity[k] = num;
        }
      }

      const payload = {
        name: name.trim(),
        phone: phone.trim(),
        skills,
        equipment,
        declaredCapacity:
          Object.keys(declaredCapacity).length > 0 ? declaredCapacity : null,
        locationText: locationText.trim(),
      };

      const latNum = Number(latitude);
      const lonNum = Number(longitude);
      if (
        latitude !== '' &&
        longitude !== '' &&
        Number.isFinite(latNum) &&
        Number.isFinite(lonNum)
      ) {
        payload.location = { latitude: latNum, longitude: lonNum };
      }

      const res = await updateVolunteerProfile(payload);
      if (res?.volunteer) {
        onSaved?.(res.volunteer);
      }
      setSuccess('Capabilities and profile updated.');
    } catch (err) {
      setError(err?.message || 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-4">
      <div className="bg-[#171717] rounded-[24px] p-4 sm:p-5 text-white space-y-4 shadow-sm">
        <div>
          <h2 className="text-base font-semibold">Profile & Declared Help</h2>
          <p className="text-xs text-[#8E8E8E]">
            Organization: {volunteer?.organization?.name || volunteer?.orgId}
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 px-3.5 py-2.5 text-xs text-[#FF8589]"
          >
            {error}
          </div>
        )}

        {success && (
          <div
            role="status"
            className="rounded-2xl bg-[#202020] px-3.5 py-2.5 text-xs text-[#FF8589]"
          >
            {success}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="prof-name" className="block text-xs text-[#C8C8C8] mb-1">
              Full Name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-11 rounded-2xl bg-[#202020] px-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
            />
          </div>
          <div>
            <label htmlFor="prof-phone" className="block text-xs text-[#C8C8C8] mb-1">
              Phone
            </label>
            <input
              id="prof-phone"
              type="tel"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="w-full h-11 rounded-2xl bg-[#202020] px-3.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
            />
          </div>
        </div>

        {/* Skills */}
        <div>
          <p className="text-xs text-[#C8C8C8] mb-2">Declared Skills</p>
          <div className="flex flex-wrap gap-1.5">
            {SKILL_OPTIONS.map((sk) => {
              const active = skills.includes(sk.id);
              return (
                <button
                  key={sk.id}
                  type="button"
                  onClick={() => toggleItem(setSkills, sk.id)}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                    active
                      ? 'bg-[#FF8589] text-[#171717]'
                      : 'bg-[#202020] text-[#C8C8C8] hover:text-white'
                  }`}
                >
                  {sk.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Equipment */}
        <div>
          <p className="text-xs text-[#C8C8C8] mb-2">Declared Equipment & Resources</p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {EQUIPMENT_OPTIONS.map((eq) => {
              const active = equipment.includes(eq);
              return (
                <button
                  key={eq}
                  type="button"
                  onClick={() => toggleItem(setEquipment, eq)}
                  className={`h-10 rounded-2xl px-3 text-xs font-medium capitalize flex items-center justify-between cursor-pointer ${
                    active
                      ? 'bg-[#FF8589] text-[#171717]'
                      : 'bg-[#202020] text-[#E0E0E0]'
                  }`}
                >
                  <span>{eq.replace(/_/g, ' ')}</span>
                  {active && <Check className="w-3.5 h-3.5" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Self-Declared Capacity */}
        <div>
          <p className="text-xs text-[#C8C8C8] mb-2">Self-Declared Capacity</p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {CAPACITY_FIELDS.map((field) => (
              <div key={field.key}>
                <label
                  htmlFor={`prof-cap-${field.key}`}
                  className="block text-[10.5px] text-[#8E8E8E] mb-1"
                >
                  {field.label}
                </label>
                <input
                  id={`prof-cap-${field.key}`}
                  type="number"
                  min="0"
                  value={capacityInputs[field.key] ?? ''}
                  onChange={(e) =>
                    setCapacityInputs((prev) => ({
                      ...prev,
                      [field.key]: e.target.value,
                    }))
                  }
                  placeholder="0"
                  className="w-full h-10 rounded-xl bg-[#202020] px-3 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Location */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#C8C8C8]">Base Location</span>
            <button
              type="button"
              onClick={handleUseGps}
              disabled={locating}
              className="text-xs text-[#FF8589] inline-flex items-center gap-1 hover:underline cursor-pointer"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              {locating ? 'Locating...' : 'Update GPS'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <input
              type="number"
              step="any"
              value={latitude}
              onChange={(e) => setLatitude(e.target.value)}
              placeholder="Latitude"
              aria-label="Latitude"
              className="w-full h-10 rounded-xl bg-[#202020] px-3 text-xs text-white"
            />
            <input
              type="number"
              step="any"
              value={longitude}
              onChange={(e) => setLongitude(e.target.value)}
              placeholder="Longitude"
              aria-label="Longitude"
              className="w-full h-10 rounded-xl bg-[#202020] px-3 text-xs text-white"
            />
          </div>
          <input
            type="text"
            value={locationText}
            onChange={(e) => setLocationText(e.target.value)}
            placeholder="Area / landmark description"
            aria-label="Location description"
            className="w-full h-10 rounded-xl bg-[#202020] px-3 text-xs text-white placeholder:text-[#777777]"
          />
        </div>

        {/* Read-only Coordinator-Verified Capacity */}
        <div className="bg-[#202020] rounded-2xl p-3 space-y-1">
          <p className="text-[11px] font-medium text-[#FF8589] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            Coordinator-Verified Capacity (Read-only)
          </p>
          {volunteer?.verifiedCapacity ? (
            <p className="text-xs text-[#E0E0E0]">
              {Object.entries(volunteer.verifiedCapacity)
                .map(([k, v]) => `${k.replace(/_/g, ' ')}: ${v}`)
                .join(' • ')}
            </p>
          ) : (
            <p className="text-xs text-[#777777]">
              Not verified by coordinator yet. Volunteers cannot modify verified capacity.
            </p>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full h-11 rounded-full bg-[#FF8589] text-sm font-semibold text-[#171717] hover:bg-[#ff7277] disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          {saving && <Loader2 className="w-4 h-4 animate-spin" />}
          Save Profile & Capabilities
        </button>
      </div>

      <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
        {onSwitchToVictim && (
          <button
            type="button"
            onClick={onSwitchToVictim}
            className="w-full sm:flex-1 h-11 min-h-[44px] shrink-0 rounded-full bg-[#171717] px-4 text-xs font-medium text-white hover:bg-[#202020] inline-flex items-center justify-center transition cursor-pointer"
          >
            Victim View
          </button>
        )}
        <button
          type="button"
          onClick={onLogout}
          className="w-full sm:flex-1 h-11 min-h-[44px] shrink-0 rounded-full bg-[#171717] px-4 text-xs font-semibold text-[#FF8589] hover:bg-[#202020] inline-flex items-center justify-center transition cursor-pointer"
        >
          Sign Out
        </button>
      </div>
    </form>
  );
};

export default VolunteerProfileEditor;
