import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  DollarSign,
  Home,
  Info,
  Maximize2,
  Minimize2,
  Percent,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  CLEAN_TYPE_LABELS,
  FIELD_LIMITS,
  type CleanType,
  type HostType,
  type JobUrgency,
  type Property,
} from '../types/linx';
import {
  calculateInstantQuote,
  estimateCleanMinutes,
  formatDurationMinutes,
  FREQUENCY_LABELS,
  type CleanFrequency,
} from '../lib/turnoverPricing';

export interface InstantQuoteWidgetProps {
  hostType: HostType;
  properties?: Property[];
  onPostJobWithQuote: (preset: {
    propertyId?: string;
    propertyName?: string;
    town?: string;
    beds: number;
    baths: number;
    sqft: number;
    cleanType: CleanType;
    postedPrice: number;
    urgency?: JobUrgency;
    notes?: string;
  }) => void;
  onOpenAutoSchedule?: (propertyId: string) => void;
  initiallyExpanded?: boolean;
  expanded?: boolean;
  onToggleExpanded?: () => void;
  title?: string;
  subtitle?: string;
}

const SQFT_PRESETS = [
  { label: '850 sq ft', value: 850, hint: 'Apt / Studio' },
  { label: '1,400 sq ft', value: 1400, hint: 'Condo / 2-bd' },
  { label: '1,850 sq ft', value: 1850, hint: 'Single Family' },
  { label: '2,600 sq ft', value: 2600, hint: 'Spacious Home' },
  { label: '3,800 sq ft', value: 3800, hint: 'Large Estate' },
] as const;

const BED_OPTIONS = [1, 2, 3, 4, 5, 6] as const;
const BATH_OPTIONS = [1, 1.5, 2, 2.5, 3, 3.5, 4] as const;

export function InstantQuoteCalculatorWidget({
  hostType,
  properties = [],
  onPostJobWithQuote,
  onOpenAutoSchedule,
  initiallyExpanded = true,
  expanded,
  onToggleExpanded,
  title = 'Instant Cleaning Cost Estimator',
  subtitle = 'Instant market rate, cost benchmarks, and solo turnover duration for hosts based on property square footage and bed/bath counts.',
}: InstantQuoteWidgetProps) {
  const isStr = hostType === 'str_host';

  const [internalExpanded, setInternalExpanded] = useState(initiallyExpanded);
  const isExpanded = expanded !== undefined ? expanded : internalExpanded;
  const toggleExpanded = () => {
    if (onToggleExpanded) {
      onToggleExpanded();
    } else {
      setInternalExpanded((prev) => !prev);
    }
  };
  // Start on the host's first saved property so the estimate matches the home
  // they will actually post for, rather than a generic 1,650 sq ft placeholder.
  const initialProp = properties[0];
  const initialIsStr = initialProp ? initialProp.propertyType === 'airbnb_str' : isStr;
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>(initialProp?.id ?? 'custom');

  // Core dimensional inputs
  const [sqft, setSqft] = useState<number>(initialProp?.sqft ?? 1650);
  const [beds, setBeds] = useState<number>(initialProp?.beds ?? 3);
  const [baths, setBaths] = useState<number>(initialProp?.baths ?? 2);

  // Service configuration
  const [cleanType, setCleanType] = useState<CleanType>(initialIsStr ? 'turnover' : 'standard');
  const [frequency, setFrequency] = useState<CleanFrequency>('one_time');
  const [sameDayFlip, setSameDayFlip] = useState<boolean>(initialIsStr);
  const [linensHandling, setLinensHandling] = useState<boolean>(initialIsStr);
  const [heavyTrafficOrPets, setHeavyTrafficOrPets] = useState<boolean>(false);
  const [showFeeBreakdown, setShowFeeBreakdown] = useState<boolean>(true);
  const cleanerKeepPct = 100 - FIELD_LIMITS.flatCleanerFeePct;

  // Handle property selection change
  const handlePropertySelect = (propertyId: string) => {
    setSelectedPropertyId(propertyId);
    if (propertyId === 'custom') return;

    const prop = properties.find((p) => p.id === propertyId);
    if (prop) {
      setSqft(prop.sqft);
      setBeds(prop.beds);
      setBaths(prop.baths);
      if (prop.propertyType === 'airbnb_str') {
        setCleanType('turnover');
        setSameDayFlip(true);
        setLinensHandling(true);
      } else {
        setCleanType('standard');
        setSameDayFlip(false);
        setLinensHandling(false);
      }
    }
  };

  // Live calculation
  const quoteResult = useMemo(() => {
    return calculateInstantQuote({
      beds,
      baths,
      sqft,
      cleanType,
      frequency: cleanType === 'standard' ? frequency : 'one_time',
      petsOrLinens: linensHandling || heavyTrafficOrPets,
      sameDayFlip: cleanType === 'turnover' ? sameDayFlip : false,
    });
  }, [beds, baths, sqft, cleanType, frequency, linensHandling, heavyTrafficOrPets, sameDayFlip]);

  const cleanMinutes = useMemo(() => {
    return estimateCleanMinutes(beds, baths, sqft, cleanType);
  }, [beds, baths, sqft, cleanType]);

  const cleanTimeLabel = formatDurationMinutes(cleanMinutes);
  const costPerSqft = (quoteResult.recommendedUsd / Math.max(250, sqft)).toFixed(2);
  const costPerRoom = Math.round(quoteResult.recommendedUsd / Math.max(1, beds + baths));

  const matchedProperty = properties.find((p) => p.id === selectedPropertyId);

  const handleApplyPostJob = () => {
    const urgency: JobUrgency = sameDayFlip && cleanType === 'turnover' ? 'same_day' : 'standard';
    const notesSummary = [
      `${beds} bd / ${baths} ba / ${sqft.toLocaleString()} sqft`,
      linensHandling ? 'Includes bed linens & towel laundry' : null,
      heavyTrafficOrPets ? 'Pet friendly / heavy reset' : null,
      sameDayFlip ? 'Same-day guest turnaround window' : null,
    ]
      .filter(Boolean)
      .join(' · ');

    onPostJobWithQuote({
      propertyId: matchedProperty?.id,
      propertyName: matchedProperty?.name || `${beds} Bed / ${baths} Bath Home`,
      town: matchedProperty?.town,
      beds,
      baths,
      sqft,
      cleanType,
      postedPrice: quoteResult.recommendedUsd,
      urgency,
      notes: notesSummary,
    });
  };

  const handleResetDefaults = () => {
    setSelectedPropertyId('custom');
    setSqft(1650);
    setBeds(3);
    setBaths(2);
    setCleanType(isStr ? 'turnover' : 'standard');
    setFrequency('one_time');
    setSameDayFlip(isStr);
    setLinensHandling(isStr);
    setHeavyTrafficOrPets(false);
  };

  return (
    <section
      id="instant-quote-widget"
      aria-label="Instant Cleaning Cost Estimator"
      className="glass-panel rounded-3xl overflow-hidden border border-line transition-all duration-200"
    >
      {/* Widget Header & Toggle */}
      <div className="px-5 py-4 sm:px-6 flex flex-wrap items-center justify-between gap-3 border-b border-line bg-surface-subtle/50">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Calculator className="w-5 h-5" aria-hidden="true" />
          </div>
          <div>
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="font-display text-base font-semibold text-ink">
                {title}
              </h2>
              <span className="font-mono text-xs font-medium text-accent">
                Sq.Ft · Bed/Bath
              </span>
            </div>
            <p className="text-xs text-ink-muted">
              {subtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {/* Quick-Fill From Property Dropdown */}
          {properties.length > 0 && (
            <div className="flex items-center gap-1.5 text-xs text-ink-muted">
              <Home className="w-3.5 h-3.5 text-ink-muted hidden sm:inline" aria-hidden="true" />
              <select
                aria-label="Quick-fill from property"
                value={selectedPropertyId}
                onChange={(e) => handlePropertySelect(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium text-ink bg-surface-solid border border-line rounded-xl focus:outline-none focus:border-accent cursor-pointer max-w-[200px] truncate"
              >
                <option value="custom">Custom Dimensions</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.sqft.toLocaleString()} sqft)
                  </option>
                ))}
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={handleResetDefaults}
            title="Reset to default dimensions"
            aria-label="Reset to default dimensions"
            className="p-1.5 text-ink-muted hover:text-ink rounded-xl hover:bg-surface-muted transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={toggleExpanded}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-ink bg-surface-solid hover:bg-surface-muted border border-line rounded-xl transition-colors cursor-pointer"
          >
            <span>{isExpanded ? 'Collapse' : 'Expand'}</span>
            {isExpanded ? (
              <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Collapsed Compact Strip */}
      {!isExpanded && (
        <div className="px-5 py-3 sm:px-6 flex flex-wrap items-center justify-between gap-3 bg-surface-solid">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink">
            <span className="font-semibold text-ink">
              {sqft.toLocaleString()} sq ft · {beds} bd · {baths} ba
            </span>
            <span className="text-ink-muted">·</span>
            <span className="text-ink-secondary capitalize">
              {CLEAN_TYPE_LABELS[cleanType]}
            </span>
            <span className="text-ink-muted">·</span>
            <span className="font-mono tabular-nums text-accent font-semibold">
              Est. clean ~{cleanTimeLabel}
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="text-right">
              <span className="text-xs text-ink-muted mr-1.5">Quote:</span>
              <span className="font-display font-bold text-lg text-ink tabular-nums">
                ${quoteResult.recommendedUsd}
              </span>
              <span className="text-xs text-ink-muted ml-1.5 font-mono">
                (${quoteResult.rangeLowUsd}–${quoteResult.rangeHighUsd})
              </span>
            </div>

            <button
              type="button"
              onClick={handleApplyPostJob}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-xl transition-colors cursor-pointer"
            >
              <span>Post at ${quoteResult.recommendedUsd}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* Expanded Interactive Calculator Grid */}
      {isExpanded && (
        <div className="p-5 sm:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Interactive Dimension Controls */}
          <div className="lg:col-span-7 space-y-5">
            {/* 1. Square Footage Slider & Presets */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="quote-sqft-input"
                  className="text-xs font-semibold text-ink flex items-center gap-1.5"
                >
                  <span className="font-mono text-xs text-accent">01</span>
                  <span className="font-display font-bold">Square footage</span>
                  <span className="text-xs font-normal text-ink-muted">
                    (living space)
                  </span>
                </label>
                <div className="flex items-center gap-1.5 bg-surface-solid border border-line rounded-xl px-2.5 py-1">
                  <input
                    id="quote-sqft-input"
                    type="number"
                    min={300}
                    max={6500}
                    step={25}
                    value={sqft}
                    onChange={(e) => setSqft(Math.max(250, Math.min(8000, Number(e.target.value) || 1200)))}
                    className="w-16 text-right font-mono font-bold text-sm text-ink bg-transparent focus:outline-none tabular-nums"
                  />
                  <span className="text-xs font-medium text-ink-muted">sq ft</span>
                </div>
              </div>

              {/* Range Slider */}
              <div className="pt-1">
                <input
                  aria-label="Adjust square footage"
                  type="range"
                  min={350}
                  max={5000}
                  step={50}
                  value={sqft}
                  onChange={(e) => setSqft(Number(e.target.value))}
                  className="w-full h-2 bg-line rounded-xl appearance-none cursor-pointer accent-accent"
                />
                <div className="flex justify-between text-xs text-ink-muted font-mono pt-1">
                  <span>350 sq ft</span>
                  <span>1,800 sq ft</span>
                  <span>3,200 sq ft</span>
                  <span>5,000+ sq ft</span>
                </div>
              </div>

              {/* Quick Size Presets */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {SQFT_PRESETS.map((preset) => {
                  const active = Math.abs(sqft - preset.value) < 100;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setSqft(preset.value)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-xl border transition-all cursor-pointer ${
                        active
                          ? 'bg-accent text-white border-accent shadow-xs'
                          : 'bg-surface-solid text-ink-secondary border-line hover:border-line-strong hover:text-ink'
                      }`}
                    >
                      <span>{preset.label}</span>
                      <span className="text-xs opacity-75 ml-1">({preset.hint})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Bedrooms & Bathrooms Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {/* Bedrooms */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-display font-bold text-ink">
                    <span className="font-mono text-xs font-medium text-accent">02</span>
                    Bedrooms
                  </span>
                  <span className="font-mono tabular-nums text-xs font-semibold text-ink">
                    {beds} {beds === 1 ? 'bed' : 'beds'}
                  </span>
                </div>

                <div className="grid grid-cols-6 gap-1">
                  {BED_OPTIONS.map((n) => {
                    const active = beds === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setBeds(n)}
                        className={`py-2 text-xs font-semibold rounded-xl border transition-all cursor-pointer text-center ${
                          active
                            ? 'bg-accent text-white border-accent'
                            : 'bg-surface-solid text-ink border-line hover:border-line-strong'
                        }`}
                      >
                        {n}
                        {n === 6 ? '+' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bathrooms */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-display font-bold text-ink">
                    <span className="font-mono text-xs font-medium text-accent">03</span>
                    Bathrooms
                  </span>
                  <span className="font-mono tabular-nums text-xs font-semibold text-ink">
                    {baths} {baths === 1 ? 'bath' : 'baths'}
                  </span>
                </div>

                <div className="grid grid-cols-7 gap-1">
                  {BATH_OPTIONS.map((n) => {
                    const active = baths === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setBaths(n)}
                        className={`py-2 text-xs font-semibold rounded-xl border transition-all cursor-pointer text-center ${
                          active
                            ? 'bg-accent text-white border-accent'
                            : 'bg-surface-solid text-ink border-line hover:border-line-strong'
                        }`}
                      >
                        {n}
                        {n === 4 ? '+' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 3. Cleaning Scope & Service Type */}
            <div className="space-y-2 pt-2">
              <span className="inline-flex items-center gap-1.5 font-display text-xs font-bold text-ink">
                <span className="font-mono text-xs font-medium text-accent">04</span>
                Service level &amp; scope
              </span>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {[
                  { key: 'turnover' as const, label: 'STR Turnover', hint: 'Fast Guest Flip' },
                  { key: 'standard' as const, label: 'Standard Clean', hint: 'Regular Upkeep' },
                  { key: 'deep' as const, label: 'Deep Clean', hint: 'Baseboards & Grout' },
                  { key: 'move_out' as const, label: 'Move-Out', hint: 'Empty Home Reset' },
                  { key: 'commercial' as const, label: 'Commercial', hint: 'Office / Studio' },
                ].map((type) => {
                  const active = cleanType === type.key;
                  return (
                    <button
                      key={type.key}
                      type="button"
                      onClick={() => setCleanType(type.key)}
                      className={`p-2.5 text-left rounded-xl border transition-all cursor-pointer flex flex-col justify-between ${
                        active
                          ? 'bg-accent-soft border-accent text-ink'
                          : 'bg-surface-solid border-line hover:border-line-strong text-ink-secondary'
                      }`}
                    >
                      <span className="text-xs font-bold leading-tight text-ink">{type.label}</span>
                      <span className="text-xs text-ink-muted mt-0.5">{type.hint}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 4. Add-ons & Modifiers */}
            <div className="pt-2 border-t border-line space-y-2">
              <span className="inline-flex items-center gap-1.5 font-display text-xs font-bold text-ink">
                <span className="font-mono text-xs font-medium text-accent">05</span>
                Turnaround &amp; linens add-ons
              </span>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-ink bg-surface-solid border border-line rounded-xl cursor-pointer hover:border-line-strong transition-colors">
                  <input
                    type="checkbox"
                    checked={sameDayFlip}
                    onChange={(e) => setSameDayFlip(e.target.checked)}
                    className="accent-accent rounded cursor-pointer"
                  />
                  <div>
                    <p className="font-semibold text-xs leading-none">Same-Day Flip</p>
                    <p className="text-xs text-ink-muted mt-0.5">+$25 rush bonus</p>
                  </div>
                </label>

                <label className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-ink bg-surface-solid border border-line rounded-xl cursor-pointer hover:border-line-strong transition-colors">
                  <input
                    type="checkbox"
                    checked={linensHandling}
                    onChange={(e) => setLinensHandling(e.target.checked)}
                    className="accent-accent rounded cursor-pointer"
                  />
                  <div>
                    <p className="font-semibold text-xs leading-none">Linen Laundering</p>
                    <p className="text-xs text-ink-muted mt-0.5">+$25 beds &amp; towels</p>
                  </div>
                </label>

                <label className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-ink bg-surface-solid border border-line rounded-xl cursor-pointer hover:border-line-strong transition-colors">
                  <input
                    type="checkbox"
                    checked={heavyTrafficOrPets}
                    onChange={(e) => setHeavyTrafficOrPets(e.target.checked)}
                    className="accent-accent rounded cursor-pointer"
                  />
                  <div>
                    <p className="font-semibold text-xs leading-none">Pets / Heavy Soil</p>
                    <p className="text-xs text-ink-muted mt-0.5">+$25 extra time</p>
                  </div>
                </label>
              </div>

              {cleanType === 'standard' && (
                <div className="flex items-center gap-3 pt-2">
                  <span className="text-xs text-ink-muted shrink-0">Recurring discount:</span>
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(FREQUENCY_LABELS) as CleanFrequency[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setFrequency(f)}
                        className={`px-2 py-1 text-xs font-medium rounded-xl border transition-colors cursor-pointer ${
                          frequency === f
                            ? 'bg-accent text-white border-accent'
                            : 'bg-surface-solid text-ink-secondary border-line hover:border-line-strong'
                        }`}
                      >
                        {FREQUENCY_LABELS[f]}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Live Quote Bento Display & Action Box */}
          <div className="lg:col-span-5 flex flex-col justify-between gap-5 bg-gradient-to-br from-surface-solid via-surface-subtle to-accent-soft/40 border border-line-strong rounded-2xl p-5 sm:p-6 shadow-sm">
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-bold text-ink-secondary">
                  Estimated quote
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-success">
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  Fair Market Pricing
                </span>
              </div>

              {/* Big Recommended Price */}
              <div className="space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="linx-kpi font-semibold text-4xl sm:text-5xl text-ink leading-none">
                    ${quoteResult.recommendedUsd}
                  </span>
                  <span className="text-xs font-medium text-ink-muted">
                    recommended post
                  </span>
                </div>

                <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-ink-secondary">
                  <span>Market range:</span>
                  <span className="font-semibold text-ink">
                    ${quoteResult.rangeLowUsd} – ${quoteResult.rangeHighUsd}
                  </span>
                  {quoteResult.discountPct > 0 && (
                    <span className="text-success font-bold">
                      ({quoteResult.discountPct}% off recurring)
                    </span>
                  )}
                </div>
              </div>

              {/* Duration and Cleaner Net Payout Stat Cards */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <div className="p-3 bg-surface-solid border border-line rounded-xl">
                  <div className="flex items-center gap-1.5 text-xs text-ink-muted mb-1">
                    <Clock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                    <span>Est. Duration</span>
                  </div>
                  <p className="font-display font-bold text-lg text-ink tabular-nums leading-none">
                    ~{cleanTimeLabel}
                  </p>
                  <p className="text-xs text-ink-muted mt-1">Solo professional</p>
                </div>

                <div className="p-3 bg-surface-solid border border-line rounded-xl">
                  <div className="flex items-center gap-1.5 text-xs text-ink-muted mb-1">
                    <DollarSign className="w-3.5 h-3.5 text-success" aria-hidden="true" />
                    <span>Cleaner Payout</span>
                  </div>
                  <p className="font-display font-semibold text-lg text-success tabular-nums leading-none">
                    ${quoteResult.cleanerNetUsd.toFixed(2).replace(/\.00$/, '')}
                  </p>
                  <p className="text-xs text-ink-muted mt-1">
                    ~${quoteResult.estimatedHourlyNetUsd}/hr net ({cleanerKeepPct}%)
                  </p>
                </div>
              </div>

              {/* Unit Benchmarks */}
              <div className="flex items-center justify-between px-3 py-2 bg-surface-solid border border-line rounded-xl text-xs text-ink-muted">
                <span className="flex items-center gap-1.5 font-medium text-ink-secondary">
                  <Percent className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                  Cost Benchmarks
                </span>
                <span className="font-mono tabular-nums font-semibold text-ink">
                  ${costPerSqft}/sq ft · ~${costPerRoom}/room
                </span>
              </div>

              {/* Transparent Price & Fee Breakdown */}
              <div className="pt-2 border-t border-line">
                <button
                  type="button"
                  onClick={() => setShowFeeBreakdown(!showFeeBreakdown)}
                  className="w-full flex items-center justify-between text-xs text-ink-muted hover:text-ink cursor-pointer"
                >
                  <span className="flex items-center gap-1 font-medium text-ink-secondary">
                    <Info className="w-3 h-3 text-accent" aria-hidden="true" />
                    Transparent Price &amp; Fee Breakdown
                  </span>
                  <span>{showFeeBreakdown ? 'Hide' : 'Show'}</span>
                </button>

                {showFeeBreakdown && (
                  <div className="mt-2.5 p-3 text-xs space-y-1.5 bg-surface-subtle border border-line rounded-xl">
                    <div className="flex justify-between text-ink-secondary">
                      <span>Customer Job Price:</span>
                      <span className="font-mono tabular-nums font-semibold text-ink">
                        ${quoteResult.recommendedUsd.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between text-ink-muted">
                      <span>
                        Host Booking Fee ({isStr ? 'STR Plan' : 'Homeowner'}):
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-ink">
                        {isStr ? '$0.00' : `$${FIELD_LIMITS.residentialPerJobFee}.00`}
                      </span>
                    </div>
                    <div className="flex justify-between text-ink-muted">
                      <span>Cleaner Platform Fee ({FIELD_LIMITS.flatCleanerFeePct}%):</span>
                      <span className="font-mono tabular-nums">
                        -${quoteResult.linxCleanerFeeUsd.toFixed(2)}
                      </span>
                    </div>
                    <div className="flex justify-between text-success pt-1 border-t border-line">
                      <span className="font-semibold">Cleaner Net Payout ({cleanerKeepPct}%):</span>
                      <span className="font-mono tabular-nums font-semibold">
                        ${quoteResult.cleanerNetUsd.toFixed(2)}
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted pt-1 leading-relaxed">
                      Cleaners keep {cleanerKeepPct}% of the job rate plus 100% of direct tips.
                    </p>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-ink-muted/70 leading-snug">
                Estimates are based on regional averages and may not reflect your final price. Actual cost depends on property condition, cleaner availability, and service details.
              </p>
            </div>

            {/* Direct Action Buttons */}
            <div className="space-y-2 pt-2 border-t border-line">
              <button
                type="button"
                onClick={handleApplyPostJob}
                className="w-full py-3 px-4 text-xs sm:text-sm font-semibold text-cta-ink bg-cta hover:bg-cta-hover rounded-xl shadow-sm transition-all active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" aria-hidden="true" />
                <span>Post Clean at ${quoteResult.recommendedUsd}</span>
                <ArrowRight className="w-4 h-4 ml-auto" aria-hidden="true" />
              </button>

              {isStr && matchedProperty && onOpenAutoSchedule && (
                <button
                  type="button"
                  onClick={() => onOpenAutoSchedule(matchedProperty.id)}
                  className="w-full py-2 px-3 text-xs font-semibold text-ink bg-surface-solid hover:bg-surface-muted border border-line rounded-xl transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Clock className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                  <span>Auto-Schedule Turnovers for {matchedProperty.name}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
