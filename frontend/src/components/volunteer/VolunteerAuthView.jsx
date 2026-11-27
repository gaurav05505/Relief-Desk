import React, { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Loader2,
  LocateFixed,
  Shield,
} from 'lucide-react';
import { loginVolunteer, registerVolunteer } from '../../services/volunteerApi';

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
  { key: 'rescue', label: 'People you can assist' },
  { key: 'boat', label: 'Boat capacity' },
  { key: 'vehicle', label: 'Vehicle seats' },
  { key: 'medical', label: 'Medical kits' },
  { key: 'food', label: 'Food packs' },
  { key: 'water', label: 'Water supplies' },
];

const STEP_TITLES = [
  'Organization Invitation',
  'Personal Information',
  'Skills & Capacity',
  'Equipment & Resources',
  'Location Selection',
  'Review & Register',
];

const VolunteerAuthView = ({
  initialMode = 'login',
  onNavigateMode,
  onAuthenticated,
  onBackToVictim,
}) => {
  const [mode, setMode] = useState(initialMode);
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [inviteToken, setInviteToken] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [phone, setPhone] = useState('');

  const [selectedSkills, setSelectedSkills] = useState([]);
  const [capacityInputs, setCapacityInputs] = useState({});
  const [selectedEquipment, setSelectedEquipment] = useState([]);

  const [latitude, setLatitude] = useState('');
  const [longitude, setLongitude] = useState('');
  const [locationText, setLocationText] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationStatus, setLocationStatus] = useState('');

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    setStep(1);
    onNavigateMode?.(nextMode);
  };

  const toggleItem = (setter, value) => {
    setter((prev) =>
      prev.includes(value) ? prev.filter((x) => x !== value) : [...prev, value],
    );
  };

  const handleUseBrowserGps = () => {
    if (!navigator.geolocation) {
      setLocationStatus('Browser geolocation unavailable. Enter coordinates manually.');
      return;
    }
    setLocating(true);
    setError('');
    setLocationStatus('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setLocationStatus('GPS coordinates captured.');
        setLocating(false);
      },
      () => {
        setLocationStatus(
          'Location permission denied or unavailable. Enter coordinates manually below.',
        );
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const buildDeclaredCapacity = () => {
    const out = {};
    for (const [key, val] of Object.entries(capacityInputs)) {
      if (val !== '' && val !== undefined) {
        const num = Number(val);
        if (Number.isFinite(num) && num >= 0) {
          out[key] = num;
        }
      }
    }
    return out;
  };

  const validateStep = (targetStep) => {
    setError('');
    if (targetStep === 1 && inviteToken.trim().length < 16) {
      setError('Enter a valid organization invitation token (min 16 characters).');
      return false;
    }
    if (targetStep === 2) {
      if (name.trim().length < 2) {
        setError('Enter your full name (min 2 characters).');
        return false;
      }
      if (!email.includes('@')) {
        setError('Enter a valid email address.');
        return false;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return false;
      }
      if (!/^\+?[1-9]\d{6,14}$/.test(phone.trim())) {
        setError('Enter a valid phone number (e.g. +919876543210).');
        return false;
      }
    }
    if (targetStep === 5) {
      const latNum = Number(latitude);
      const lonNum = Number(longitude);
      if (
        latitude === '' ||
        longitude === '' ||
        !Number.isFinite(latNum) ||
        !Number.isFinite(lonNum) ||
        latNum < -90 ||
        latNum > 90 ||
        lonNum < -180 ||
        lonNum > 180
      ) {
        setError('Provide valid numeric latitude (-90..90) and longitude (-180..180).');
        return false;
      }
    }
    return true;
  };

  const handleNextStep = () => {
    if (validateStep(step)) {
      setStep((prev) => Math.min(6, prev + 1));
    }
  };

  const handleLogin = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await loginVolunteer({
        email: email.trim(),
        password,
      });
      onAuthenticated?.(res);
    } catch (err) {
      setError(err?.message || 'Volunteer sign in failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (event) => {
    event.preventDefault();
    if (!validateStep(5)) return;
    setError('');
    setLoading(true);

    try {
      const res = await registerVolunteer({
        inviteToken: inviteToken.trim(),
        name: name.trim(),
        email: email.trim(),
        password,
        phone: phone.trim(),
        skills: selectedSkills,
        equipment: selectedEquipment,
        declaredCapacity: buildDeclaredCapacity(),
        location: {
          latitude: Number(latitude),
          longitude: Number(longitude),
        },
        locationText: locationText.trim(),
      });
      onAuthenticated?.(res);
    } catch (err) {
      setError(err?.message || 'Volunteer registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#111111] text-[#202020] flex flex-col">
      <header className="w-full px-4 sm:px-6 py-3.5 flex items-center justify-between max-w-xl mx-auto">
        {onBackToVictim ? (
          <button
            type="button"
            onClick={onBackToVictim}
            className="inline-flex items-center gap-2 rounded-full bg-[#1C1C1C] px-3.5 py-2 text-xs font-medium text-white hover:bg-[#262626] transition cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Victim View
          </button>
        ) : (
          <div />
        )}
        <span className="text-xs font-medium text-[#8E8E8E]">Volunteer Portal</span>
      </header>

      <main className="flex-1 bg-[#D3D3D3] rounded-t-[32px] px-4 py-6 flex items-center justify-center">
        <div className="w-full max-w-md bg-[#171717] rounded-[28px] p-5 sm:p-6 text-white shadow-lg">
          <div className="flex items-center gap-3 mb-4">
            <span className="w-10 h-10 rounded-full bg-[#202020] text-[#FF8589] flex items-center justify-center shrink-0">
              <Shield className="w-5 h-5" />
            </span>
            <div>
              <h1 className="text-base sm:text-lg font-semibold tracking-tight">
                {mode === 'login' ? 'Volunteer Sign In' : 'Volunteer Registration'}
              </h1>
              <p className="text-xs text-[#8E8E8E]">
                {mode === 'login'
                  ? 'Access your field assignments & availability'
                  : `Step ${step} of 6: ${STEP_TITLES[step - 1]}`}
              </p>
            </div>
          </div>

          {/* Mode Tabs */}
          <div className="grid grid-cols-2 gap-2 bg-[#202020] p-1 rounded-full mb-4">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`rounded-full py-2 text-xs font-medium transition cursor-pointer ${
                mode === 'login'
                  ? 'bg-[#FF8589] text-[#171717]'
                  : 'text-[#C8C8C8] hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`rounded-full py-2 text-xs font-medium transition cursor-pointer ${
                mode === 'register'
                  ? 'bg-[#FF8589] text-[#171717]'
                  : 'text-[#C8C8C8] hover:text-white'
              }`}
            >
              Register
            </button>
          </div>

          {mode === 'register' && (
            <div className="grid grid-cols-6 gap-1.5 mb-4" aria-hidden="true">
              {STEP_TITLES.map((_, idx) => (
                <span
                  key={idx}
                  className={`h-1.5 rounded-full transition ${
                    idx + 1 <= step ? 'bg-[#FF8589]' : 'bg-[#2A2A2A]'
                  }`}
                />
              ))}
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="mb-4 rounded-2xl bg-[#2A1C1D] border border-[#FF8589]/40 px-3.5 py-2.5 text-xs text-[#FF8589]"
            >
              {error}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLogin} className="space-y-3.5">
              <div>
                <label htmlFor="vol-login-email" className="block text-xs text-[#C8C8C8] mb-1">
                  Email Address
                </label>
                <input
                  id="vol-login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="volunteer@organization.org"
                  className="w-full h-11 rounded-2xl bg-[#202020] px-3.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                />
              </div>

              <div>
                <label htmlFor="vol-login-pw" className="block text-xs text-[#C8C8C8] mb-1">
                  Password
                </label>
                <input
                  id="vol-login-pw"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full h-11 rounded-2xl bg-[#202020] px-3.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-full bg-[#FF8589] text-sm font-semibold text-[#171717] hover:bg-[#ff7277] disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                Sign In as Volunteer
              </button>
            </form>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              {step === 1 && (
                <div>
                  <label htmlFor="reg-invite" className="block text-xs text-[#C8C8C8] mb-1.5">
                    Organization Invitation Token
                  </label>
                  <input
                    id="reg-invite"
                    type="text"
                    value={inviteToken}
                    onChange={(e) => setInviteToken(e.target.value)}
                    placeholder="Paste invite token from your coordinator"
                    className="w-full h-11 rounded-2xl bg-[#202020] px-3.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                  />
                  <p className="mt-2 text-[11px] text-[#8E8E8E] leading-relaxed">
                    Volunteers must join an existing Relief Desk organization using an
                    active coordinator invitation token.
                  </p>
                </div>
              )}

              {step === 2 && (
                <div className="space-y-3">
                  <div>
                    <label htmlFor="reg-name" className="block text-xs text-[#C8C8C8] mb-1">
                      Full Name
                    </label>
                    <input
                      id="reg-name"
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Your full name"
                      className="w-full h-11 rounded-2xl bg-[#202020] px-3.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-email" className="block text-xs text-[#C8C8C8] mb-1">
                      Email Address
                    </label>
                    <input
                      id="reg-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="volunteer@example.com"
                      className="w-full h-11 rounded-2xl bg-[#202020] px-3.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-phone" className="block text-xs text-[#C8C8C8] mb-1">
                      Phone Number
                    </label>
                    <input
                      id="reg-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+919876543210"
                      className="w-full h-11 rounded-2xl bg-[#202020] px-3.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-pw" className="block text-xs text-[#C8C8C8] mb-1">
                      Password (min 8 characters)
                    </label>
                    <input
                      id="reg-pw"
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a strong password"
                      className="w-full h-11 rounded-2xl bg-[#202020] px-3.5 text-sm text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                    />
                  </div>
                </div>
              )}

              {step === 3 && (
                <div className="space-y-3">
                  <div>
                    <p className="text-xs text-[#C8C8C8] mb-2">
                      Select your rescue skills (self-declared):
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {SKILL_OPTIONS.map((sk) => {
                        const active = selectedSkills.includes(sk.id);
                        return (
                          <button
                            key={sk.id}
                            type="button"
                            onClick={() => toggleItem(setSelectedSkills, sk.id)}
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

                  <div>
                    <p className="text-xs text-[#C8C8C8] mb-2">
                      Self-declared capacity (optional):
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {CAPACITY_FIELDS.map((field) => (
                        <div key={field.key}>
                          <label
                            htmlFor={`cap-${field.key}`}
                            className="block text-[10.5px] text-[#8E8E8E] mb-1"
                          >
                            {field.label}
                          </label>
                          <input
                            id={`cap-${field.key}`}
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
                            className="w-full h-9 rounded-xl bg-[#202020] px-3 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {step === 4 && (
                <div>
                  <p className="text-xs text-[#C8C8C8] mb-2.5">
                    Select available equipment and supplies you can bring:
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {EQUIPMENT_OPTIONS.map((item) => {
                      const active = selectedEquipment.includes(item);
                      return (
                        <button
                          key={item}
                          type="button"
                          onClick={() => toggleItem(setSelectedEquipment, item)}
                          className={`h-11 rounded-2xl px-3 text-xs font-medium capitalize text-left flex items-center justify-between transition cursor-pointer ${
                            active
                              ? 'bg-[#FF8589] text-[#171717]'
                              : 'bg-[#202020] text-[#E0E0E0] hover:bg-[#2a2a2a]'
                          }`}
                        >
                          <span>{item.replace(/_/g, ' ')}</span>
                          {active && <Check className="w-4 h-4 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {step === 5 && (
                <div className="space-y-3">
                  <button
                    type="button"
                    onClick={handleUseBrowserGps}
                    disabled={locating}
                    className="w-full h-11 rounded-full bg-[#202020] text-xs font-medium text-[#FF8589] hover:bg-[#2a2a2a] inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LocateFixed className="w-4 h-4" />
                    {locating ? 'Getting GPS Coordinates...' : 'Use Current GPS Location'}
                  </button>

                  {locationStatus && (
                    <p className="text-[11px] text-[#C8C8C8]">{locationStatus}</p>
                  )}

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="reg-lat" className="block text-[11px] text-[#8E8E8E] mb-1">
                        Latitude
                      </label>
                      <input
                        id="reg-lat"
                        type="number"
                        step="any"
                        value={latitude}
                        onChange={(e) => setLatitude(e.target.value)}
                        placeholder="28.4744"
                        className="w-full h-10 rounded-2xl bg-[#202020] px-3 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-lon" className="block text-[11px] text-[#8E8E8E] mb-1">
                        Longitude
                      </label>
                      <input
                        id="reg-lon"
                        type="number"
                        step="any"
                        value={longitude}
                        onChange={(e) => setLongitude(e.target.value)}
                        placeholder="77.5040"
                        className="w-full h-10 rounded-2xl bg-[#202020] px-3 text-xs text-white focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="reg-loc-text" className="block text-[11px] text-[#8E8E8E] mb-1">
                      Area / Landmark (optional)
                    </label>
                    <input
                      id="reg-loc-text"
                      type="text"
                      value={locationText}
                      onChange={(e) => setLocationText(e.target.value)}
                      placeholder="Near Knowledge Park III, Greater Noida"
                      className="w-full h-10 rounded-2xl bg-[#202020] px-3 text-xs text-white placeholder:text-[#777777] focus:outline-none focus:ring-2 focus:ring-[#FF8589]"
                    />
                  </div>
                </div>
              )}

              {step === 6 && (
                <div className="bg-[#202020] rounded-2xl p-3.5 text-xs space-y-2 text-[#C8C8C8]">
                  <p>
                    <span className="text-[#777777]">Name: </span>
                    <span className="text-white">{name}</span>
                  </p>
                  <p>
                    <span className="text-[#777777]">Email / Phone: </span>
                    {email} • {phone}
                  </p>
                  <p>
                    <span className="text-[#777777]">Skills: </span>
                    {selectedSkills.length > 0
                      ? selectedSkills.map((s) => s.replace(/_/g, ' ')).join(', ')
                      : 'None selected'}
                  </p>
                  <p>
                    <span className="text-[#777777]">Equipment: </span>
                    {selectedEquipment.length > 0
                      ? selectedEquipment.map((e) => e.replace(/_/g, ' ')).join(', ')
                      : 'None selected'}
                  </p>
                  <p>
                    <span className="text-[#777777]">Location: </span>
                    {locationText || `${latitude}, ${longitude}`}
                  </p>
                  <p className="text-[11px] text-[#FF8589] pt-1">
                    Initial availability will start as Offline until you go Available.
                  </p>
                </div>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                {step > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setStep((prev) => Math.max(1, prev - 1));
                    }}
                    className="h-11 px-4 rounded-full bg-[#202020] text-xs font-medium text-white hover:bg-[#2a2a2a] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back
                  </button>
                )}

                {step < 6 ? (
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="flex-1 h-11 rounded-full bg-[#FF8589] text-xs font-semibold text-[#171717] hover:bg-[#ff7277] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    Continue
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={loading}
                    className="flex-1 h-11 rounded-full bg-[#FF8589] text-xs font-semibold text-[#171717] hover:bg-[#ff7277] disabled:opacity-60 inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {loading && <Loader2 className="w-4 h-4 animate-spin" />}
                    Complete Registration
                  </button>
                )}
              </div>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};

export default VolunteerAuthView;
