function Results = Saudi_IEEE33_Optimization(mpc0, Profiles, Settings)
% SAUDI_IEEE33_OPTIMIZATION  Fixed one-DG and two-DG design for four Saudi scenarios.
%
%   Results = Saudi_IEEE33_Optimization(mpc0, Profiles, Settings)
%
%   Called by Saudi_IEEE33_Main.m. Uses MATPOWER runpf on the supplied case33bw
%   network (mpc0 is never modified; each power flow works on a copy).
%
%   DESIGN RULE: ONE DG design (buses + capacities) is selected and then applied
%   unchanged to all 24 hours of all four scenarios (Summer/Winter x Weekday/
%   Weekend). Designs are never selected per scenario.
%
%   DG MODEL (assumption): constant active power P at power factor
%   Settings.DGPowerFactor (lagging, so Q = P*tan(acos(PF)) is injected); it is
%   modelled as a negative PQ load at its bus. The slack bus is not a candidate.
%
%   SELECTION RULE (professor's criteria, in this order of use)
%     Hard constraints: (2) every bus within Settings.VoltageLimits in every hour
%       of every scenario, converged power flow, and (7) no branch overload
%       wherever a thermal rating exists.
%     Among feasible designs, lexicographic order:
%       (1) minimum scenario-weighted daily active energy loss
%       (3) minimum voltage deviation  (weighted mean of hourly sum|V-1|)
%       (4) maximum of the lowest bus voltage
%       (5) fewest undervoltage bus-hours
%       (6) minimum scenario-weighted daily reactive loss
%     Ties in loss are taken at 1 kWh/day resolution. If NO feasible design
%     exists, the design with the fewest voltage-violation bus-hours, then
%     overload hours, then lowest loss is returned and flagged (Feasible=false).
%
%   THERMAL LIMITS: case33bw has RATE_A = 0 (no limit). In that case NO thermal
%   verification is performed or claimed: BranchRatingMVA and BranchLoading_pu
%   are NaN, and overload is not part of feasibility. Apparent power BranchS_MVA
%   is always reported. Optional: Settings.UseAssumedBranchRatings = true uses
%   max(BranchRatingMargin x highest base-case flow, BranchRatingFloorMVA) as an
%   ASSUMED rating (not a verified limit); Results.ThermalLimits states the mode.
%
%   SEARCH (coarse to fine, with early rejection)
%     Stage 1  coarse grid of all candidate buses (and all bus pairs for two DGs)
%              x DG sizes (Settings.CoarseStepMW), screened with 3 power flows
%              (global peak, global minimum and mid-load point of the 4 curves).
%     Stage 2  the best screened candidates (Settings.TwoDGShortlistSize; one DG:
%              Settings.OneDGShortlistSize or default) get the full evaluation:
%              4 scenarios x 24 h = 96 power flows, critical points first.
%     Stage 3  fine local search (Settings.FineStepMW within +/-FineSpanMW) around
%              the best Settings.TwoDGRefineCount designs, same bus locations.
%     Early rejection: once a feasible incumbent exists, a candidate is dropped as
%     soon as a power flow fails, a voltage/overload violation appears, or its
%     running weighted loss exceeds the incumbent loss. The two-DG stage 1 grid is
%     the most expensive part (roughly 5-15 min in normal mode; QuickMode is fast).
%
%   OUTPUT: Results.Base / .OneDG / .TwoDG (design structs), .BranchRatingMVA,
%   .ThermalLimits, .Search (ranked tables), .Selection (rule and statistics).

tTotal = tic;
ctx = build_context(mpc0, Profiles, Settings);
c = cand_cols();
say(ctx, 'Started: %d buses, %d branches (%d in service), %d scenarios x 24 h.', ...
    ctx.nBus, ctx.nBranch, nnz(ctx.mpc.branch(:, 11) == 1), 4);

%% 1. BASE CASE (four scenarios, 24 h each) --------------------------------
optFull = struct('Points', ctx.fullPts, 'Store', true, 'EarlyReject', false, 'LossBound', Inf);
tBase = tic;
EBase = eval_design(ctx, [], [], optFull);
nPF = EBase.NRun;
if ~all(EBase.Ok(:))
    error('Saudi_IEEE33_Optimization:BaseNotConverged', 'Base-case power flow failed in at least one hour.');
end
secPerPF = toc(tBase) / EBase.NRun;
say(ctx, 'Base case done (%.1f ms per power flow).', 1e3 * secPerPF);

%% 2. BRANCH RATINGS / THERMAL-LIMIT STATUS --------------------------------
[ctx.rating, thermal] = determine_ratings(ctx, EBase);
if ~thermal.Verified
    warning('Saudi_IEEE33_Optimization:NoThermalLimits', ...
        ['%s Branch overload is NOT verified; BranchLoading_pu is NaN where no rating exists.'], thermal.Note);
end
say(ctx, 'Thermal limits: %s', thermal.Note);
Base = build_design(ctx, 'Base case', [], [], EBase);

%% 3. ONE FIXED DG ----------------------------------------------------------
lo = ctx.sizeLim(1); hiOne = min(ctx.sizeLim(2), ctx.maxTotal);
sizesC1 = size_grid(lo, hiOne, ctx.coarse);
nC1 = numel(ctx.candBuses) * numel(sizesC1);
say(ctx, 'ONE DG: coarse screening of %d candidates (%d buses x %d sizes, 3 power flows each)...', ...
    nC1, numel(ctx.candBuses), numel(sizesC1));
optScr = struct('Points', ctx.scrPts, 'Store', false, 'EarlyReject', false, 'LossBound', Inf);
scr1 = nan(nC1, 5); k = 0;
for b = ctx.candBuses
    for p = sizesC1
        E = eval_design(ctx, b, p, optScr); nPF = nPF + E.NRun;
        k = k + 1; scr1(k, :) = [b 0 p 0 screen_score(summarize_eval(ctx, E, false))];
    end
    if mod(b, 8) == 0, say(ctx, '  one-DG screening: bus %d of %d done.', b, ctx.nBus); end
end
[~, o1] = sort(scr1(:, 5));
nShort1 = min(nC1, ctx.oneShortlist);
say(ctx, 'ONE DG: full 96-flow evaluation of the best %d screened candidates...', nShort1);
nSeed1 = min(ctx.nRefine, nShort1);
pool1 = nan(nShort1 + nSeed1 * 81 + 10, c.nCol); cnt1 = 0;
st1 = struct('bound', Inf, 'nPF', 0, 'nRej', 0, 'seen', containers.Map('KeyType', 'char', 'ValueType', 'logical'));
for i = 1:nShort1
    [pool1, cnt1, st1] = try_add(ctx, pool1, cnt1, scr1(o1(i), 1), scr1(o1(i), 3), 1, st1);
end
ord = rank_rows(pool1(1:cnt1, :));
say(ctx, 'ONE DG: fine search around the best %d designs (step %.3f MW)...', nSeed1, ctx.fine);
for i = 1:min(nSeed1, numel(ord))
    seed = pool1(ord(i), :);
    for p = fine_grid(seed(c.P1), ctx.span, ctx.fine, lo, hiOne)
        [pool1, cnt1, st1] = try_add(ctx, pool1, cnt1, seed(c.Bus1), p, 2, st1);
    end
end
nPF = nPF + st1.nPF;
pool1 = pool1(1:cnt1, :);
[order1, feas1] = rank_rows(pool1);
if isempty(order1), error('Saudi_IEEE33_Optimization:NoOneDG', 'No converged one-DG design was found.'); end
best1 = pool1(order1(1), :);
say(ctx, 'ONE DG result: bus %d, %.3f MW, weighted loss %.3f MWh/day, feasible = %d (%d designs evaluated, %d rejected early).', ...
    best1(c.Bus1), best1(c.P1), best1(c.Loss), feas1(order1(1)), cnt1, st1.nRej);
if ~feas1(order1(1))
    warning('Saudi_IEEE33_Optimization:NoFeasibleOneDG', ...
        'No one-DG design satisfies the voltage limits in all scenarios; the least-violating design is returned.');
end
EOne = eval_design(ctx, best1(c.Bus1), best1(c.P1), optFull); nPF = nPF + EOne.NRun;
OneDG = build_design(ctx, 'One DG', best1(c.Bus1), best1(c.P1), EOne);

%% 4. TWO FIXED DGs ---------------------------------------------------------
buses2 = ctx.candBuses;
if ctx.quick, buses2 = buses2(1:2:end); end
pairs = nchoosek(buses2, 2);
sizesC2 = size_grid(lo, min(ctx.sizeLim(2), ctx.maxTotal), ctx.coarse);
[S1g, S2g] = ndgrid(sizesC2, sizesC2);
valid = (S1g(:) + S2g(:)) <= ctx.maxTotal + 1e-9;
sizePairs = [S1g(valid), S2g(valid)];
nC2 = size(pairs, 1) * size(sizePairs, 1);
say(ctx, 'TWO DGs: coarse screening of %d candidates (%d bus pairs x %d size pairs, 3 power flows each)...', ...
    nC2, size(pairs, 1), size(sizePairs, 1));
scr2 = nan(nC2, 5); k = 0; tScr = tic;
for ip = 1:size(pairs, 1)
    for is = 1:size(sizePairs, 1)
        E = eval_design(ctx, pairs(ip, :), sizePairs(is, :), optScr); nPF = nPF + E.NRun;
        k = k + 1; scr2(k, :) = [pairs(ip, :) sizePairs(is, :) screen_score(summarize_eval(ctx, E, false))];
    end
    if mod(ip, 40) == 0 || ip == size(pairs, 1)
        say(ctx, '  two-DG screening: %d/%d bus pairs, %.1f min elapsed, about %.1f min left.', ip, size(pairs, 1), ...
            toc(tScr) / 60, toc(tScr) / ip * (size(pairs, 1) - ip) / 60);
    end
end
[~, o2] = sort(scr2(:, 5));
nShort2 = min([nC2, ctx.twoShortlist, nnz(isfinite(scr2(:, 5)))]);
if nShort2 < 1, error('Saudi_IEEE33_Optimization:NoTwoDG', 'No two-DG candidate converged during screening.'); end
say(ctx, 'TWO DGs: full 96-flow evaluation of the best %d screened candidates...', nShort2);
nSeed2 = min(ctx.nRefine, nShort2);
pool2 = nan(nShort2 + nSeed2 * 81 + 10, c.nCol); cnt2 = 0;
st2 = struct('bound', Inf, 'nPF', 0, 'nRej', 0, 'seen', containers.Map('KeyType', 'char', 'ValueType', 'logical'));
for i = 1:nShort2
    [pool2, cnt2, st2] = try_add(ctx, pool2, cnt2, scr2(o2(i), 1:2), scr2(o2(i), 3:4), 1, st2);
    if mod(i, 50) == 0, say(ctx, '  two-DG full evaluation: %d/%d (%d rejected early).', i, nShort2, st2.nRej); end
end
ord = rank_rows(pool2(1:cnt2, :));
say(ctx, 'TWO DGs: fine search around the best %d designs (step %.3f MW)...', nSeed2, ctx.fine);
for i = 1:min(nSeed2, numel(ord))
    seed = pool2(ord(i), :);
    g1 = fine_grid(seed(c.P1), ctx.span, ctx.fine, lo, ctx.sizeLim(2));
    g2 = fine_grid(seed(c.P2), ctx.span, ctx.fine, lo, ctx.sizeLim(2));
    for p1 = g1
        for p2 = g2
            if p1 + p2 > ctx.maxTotal + 1e-9, continue; end
            [pool2, cnt2, st2] = try_add(ctx, pool2, cnt2, [seed(c.Bus1) seed(c.Bus2)], [p1 p2], 2, st2);
        end
    end
end
nPF = nPF + st2.nPF;
pool2 = pool2(1:cnt2, :);
[order2, feas2] = rank_rows(pool2);
if isempty(order2), error('Saudi_IEEE33_Optimization:NoTwoDG', 'No converged two-DG design was found.'); end
best2 = pool2(order2(1), :);
say(ctx, 'TWO DGs result: buses %d & %d, %.3f & %.3f MW, weighted loss %.3f MWh/day, feasible = %d (%d designs evaluated, %d rejected early).', ...
    best2(c.Bus1), best2(c.Bus2), best2(c.P1), best2(c.P2), best2(c.Loss), feas2(order2(1)), cnt2, st2.nRej);
if ~feas2(order2(1))
    warning('Saudi_IEEE33_Optimization:NoFeasibleTwoDG', ...
        'No two-DG design satisfies the voltage limits in all scenarios; the least-violating design is returned.');
end
ETwo = eval_design(ctx, [best2(c.Bus1) best2(c.Bus2)], [best2(c.P1) best2(c.P2)], optFull); nPF = nPF + ETwo.NRun;
TwoDG = build_design(ctx, 'Two DGs', [best2(c.Bus1) best2(c.Bus2)], [best2(c.P1) best2(c.P2)], ETwo);

%% 5. ASSEMBLE RESULTS ------------------------------------------------------
Results = struct();
Results.Base = Base;
Results.OneDG = OneDG;
Results.TwoDG = TwoDG;
Results.BranchRatingMVA = ctx.rating;                 % NaN where no rating exists
Results.ThermalLimits = thermal;
Results.Search = struct( ...
    'OneDG', pool_table(pool1, order1, feas1), ...
    'TwoDG', pool_table(pool2, order2, feas2), ...
    'OneDGCriteriaBest', criteria_table(pool1, feas1), ...
    'TwoDGCriteriaBest', criteria_table(pool2, feas2));
Results.Selection = struct( ...
    'Rule', ['Same DG design for all 4 scenarios x 24 h. Hard constraints: voltage 0.95-1.05 p.u. at every bus/hour, ' ...
             'converged power flow, no overload where a rating exists. Then lexicographic: min weighted active loss, ' ...
             'min voltage deviation, max lowest voltage, min undervoltage bus-hours, min weighted reactive loss.'], ...
    'CriteriaPriority', {ctx.criteria}, ...
    'ScenarioWeights', ctx.w, ...
    'OneDGFeasible', feas1(order1(1)), 'TwoDGFeasible', feas2(order2(1)), ...
    'OneDGDesignsEvaluated', cnt1, 'TwoDGDesignsEvaluated', cnt2, ...
    'OneDGScreened', nC1, 'TwoDGScreened', nC2, ...
    'OneDGRejectedEarly', st1.nRej, 'TwoDGRejectedEarly', st2.nRej, ...
    'ThermalVerified', thermal.Verified, ...
    'PowerFlowCount', nPF, 'Seconds', toc(tTotal));
say(ctx, 'Finished: %d power flows in %.1f min.', nPF, toc(tTotal) / 60);
end

%% ========================= LOCAL FUNCTIONS ================================
function say(ctx, fmt, varargin)
% Progress message (suppressed when Settings.Verbose = false).
    if ctx.verbose
        fprintf('[Opt %s] %s\n', datestr(now, 'HH:MM:SS'), sprintf(fmt, varargin{:}));
    end
end

function ctx = build_context(mpc0, Profiles, S)
% Validates inputs and prepares constants used by all evaluations.
    if ~isstruct(mpc0) || ~isfield(mpc0, 'bus') || ~isfield(mpc0, 'branch')
        error('Saudi_IEEE33_Optimization:BadInput', 'mpc0 must be a MATPOWER case struct.');
    end
    need = {'VoltageLimits', 'DGPowerFactor', 'DGSizeLimitsMW', 'DGMaxTotalFraction', 'CoarseStepMW', ...
            'FineStepMW', 'FineSpanMW', 'TwoDGShortlistSize', 'TwoDGRefineCount', 'ScenarioWeights', ...
            'CandidateBuses', 'TimeStepHours'};
    miss = need(~isfield(S, need));
    if ~isempty(miss)
        error('Saudi_IEEE33_Optimization:BadSettings', 'Settings is missing: %s', strjoin(miss, ', '));
    end
    if ~isfield(Profiles, 'Multipliers') || ~isequal(size(Profiles.Multipliers), [24 4])
        error('Saudi_IEEE33_Optimization:BadProfiles', 'Profiles.Multipliers must be 24 x 4.');
    end
    ctx.mpc = mpc0;
    ctx.nBus = size(mpc0.bus, 1); ctx.nBranch = size(mpc0.branch, 1);
    if ~isequal(mpc0.bus(:, 1), (1:ctx.nBus)')
        error('Saudi_IEEE33_Optimization:BadCase', 'Bus numbers must be 1..N in order.');
    end
    ctx.busIds = mpc0.bus(:, 1);
    ctx.bus0 = mpc0.bus; ctx.pd0 = mpc0.bus(:, 3); ctx.qd0 = mpc0.bus(:, 4);
    ctx.mult = Profiles.Multipliers;
    ctx.w = S.ScenarioWeights(:)' / sum(S.ScenarioWeights);
    ctx.dt = S.TimeStepHours;
    ctx.vLim = S.VoltageLimits(:)';
    ctx.tanPhi = tan(acos(S.DGPowerFactor));
    ctx.sizeLim = S.DGSizeLimitsMW(:)';
    ctx.maxTotal = S.DGMaxTotalFraction * sum(ctx.pd0);
    ctx.candBuses = S.CandidateBuses(:)';
    ctx.coarse = S.CoarseStepMW; ctx.fine = S.FineStepMW; ctx.span = S.FineSpanMW;
    ctx.twoShortlist = S.TwoDGShortlistSize; ctx.nRefine = max(1, S.TwoDGRefineCount);
    ctx.quick = isfield(S, 'QuickMode') && S.QuickMode;
    if isfield(S, 'OneDGShortlistSize'), ctx.oneShortlist = S.OneDGShortlistSize;
    elseif ctx.quick, ctx.oneShortlist = 8; else, ctx.oneShortlist = 25; end
    ctx.verbose = ~isfield(S, 'Verbose') || S.Verbose;
    if isfield(S, 'MatpowerOptions'), mo = S.MatpowerOptions; else, mo = mpoption(); end
    ctx.mpopt = mpoption(mo, 'verbose', 0, 'out.all', 0);
    ctx.settings = S;
    if isfield(S, 'CriteriaPriority'), ctx.criteria = S.CriteriaPriority; else, ctx.criteria = {}; end
    ctx.rating = nan(ctx.nBranch, 1);                    % replaced after the base case
    % Screening points [scenario hour]: global peak, global minimum, mid-load point
    [~, iPk] = max(ctx.mult(:)); [~, iMn] = min(ctx.mult(:));
    [~, iMd] = min(abs(ctx.mult(:) - mean(ctx.mult(:))));
    [hP, sP] = ind2sub([24 4], iPk); [hN, sN] = ind2sub([24 4], iMn); [hM, sM] = ind2sub([24 4], iMd);
    ctx.scrPts = unique([sP hP; sN hN; sM hM], 'rows', 'stable');
    % Full evaluation list, critical points first (fast early rejection)
    [Sg, Hg] = ndgrid(1:4, 1:24); allPts = [Sg(:), Hg(:)];
    rest = allPts(~ismember(allPts, ctx.scrPts, 'rows'), :);
    ctx.fullPts = [ctx.scrPts; rest];
end

function r = run_point(ctx, s, h, dgBus, dgP)
% One MATPOWER power flow: scenario s, hour h, with DGs as negative PQ loads.
    m = ctx.mult(h, s);
    bus = ctx.bus0;
    bus(:, 3) = ctx.pd0 * m;
    bus(:, 4) = ctx.qd0 * m;
    if ~isempty(dgBus)
        bus(dgBus, 3) = bus(dgBus, 3) - dgP(:);
        bus(dgBus, 4) = bus(dgBus, 4) - dgP(:) * ctx.tanPhi;
    end
    mpc = ctx.mpc; mpc.bus = bus;
    r.ok = false; r.V = []; r.Pl = NaN; r.Ql = NaN; r.S = [];
    try
        [res, success] = runpf(mpc, ctx.mpopt);
    catch
        success = false; res = [];
    end
    if success
        br = res.branch;
        br(~isfinite(br)) = 0;
        br(ctx.mpc.branch(:, 11) == 0, 14:17) = 0;       % open tie lines carry no flow
        r.ok = true;
        r.V = res.bus(:, 8)';
        r.Pl = sum(br(:, 14) + br(:, 16));               % MW
        r.Ql = sum(br(:, 15) + br(:, 17));               % MVAr
        r.S = max(hypot(br(:, 14), br(:, 15)), hypot(br(:, 16), br(:, 17)))';   % MVA
    end
end

function E = eval_design(ctx, dgBus, dgP, opt)
% Evaluates a DG design on the point list opt.Points ([scenario hour] rows).
% opt.EarlyReject: stop at the first failure/violation or when the running
% weighted loss exceeds opt.LossBound. opt.Store keeps V and S for all points.
    nB = ctx.nBus; nBr = ctx.nBranch;
    E.Ploss = nan(24, 4); E.Qloss = nan(24, 4); E.Vmin = nan(24, 4); E.Vmax = nan(24, 4);
    E.VminBus = nan(24, 4); E.VD = nan(24, 4); E.Under = nan(24, 4); E.Over = nan(24, 4); E.Ovl = nan(24, 4);
    E.Run = false(24, 4); E.Ok = false(24, 4);
    if opt.Store, E.V = nan(24, nB, 4); E.S = nan(24, nBr, 4); end
    E.Rejected = false; E.NRun = 0;
    wRun = 0;
    for p = 1:size(opt.Points, 1)
        s = opt.Points(p, 1); h = opt.Points(p, 2);
        r = run_point(ctx, s, h, dgBus, dgP);
        E.NRun = E.NRun + 1; E.Run(h, s) = true; E.Ok(h, s) = r.ok;
        under = 0; over = 0; ovl = false;
        if r.ok
            [vm, im] = min(r.V);
            under = sum(r.V < ctx.vLim(1) - 1e-9);
            over  = sum(r.V > ctx.vLim(2) + 1e-9);
            ovl   = any(r.S(:) ./ ctx.rating(:) > 1 + 1e-9);        % NaN rating -> false
            E.Ploss(h, s) = r.Pl; E.Qloss(h, s) = r.Ql;
            E.Vmin(h, s) = vm; E.VminBus(h, s) = im; E.Vmax(h, s) = max(r.V);
            E.VD(h, s) = sum(abs(r.V - 1));
            E.Under(h, s) = under; E.Over(h, s) = over; E.Ovl(h, s) = ovl;
            if opt.Store, E.V(h, :, s) = r.V; E.S(h, :, s) = r.S; end
            wRun = wRun + ctx.w(s) * r.Pl * ctx.dt;
        end
        if opt.EarlyReject
            if ~r.ok || under > 0 || over > 0 || ovl || wRun > opt.LossBound + 2e-3
                E.Rejected = true; return;
            end
        end
    end
end

function m = summarize_eval(ctx, E, full)
% Condenses an evaluation. full = true: all 96 points, weighted daily metrics.
% full = false: screening proxy computed from the few screening points.
    idx = E.Run;
    m.Conv = all(E.Ok(idx));
    m.Complete = full && all(E.Run(:));
    if ~m.Conv
        m.Loss = Inf; m.Q = Inf; m.VD = Inf; m.Vmin = 0; m.Vmax = 0; m.Under = Inf; m.Over = Inf; m.Ovl = Inf;
        return;
    end
    if full && m.Complete
        m.Loss = sum(sum(E.Ploss, 1) .* ctx.w) * ctx.dt;
        m.Q    = sum(sum(E.Qloss, 1) .* ctx.w) * ctx.dt;
        m.VD   = sum(mean(E.VD, 1) .* ctx.w);
    else
        m.Loss = 24 * ctx.dt * mean(E.Ploss(idx));
        m.Q    = 24 * ctx.dt * mean(E.Qloss(idx));
        m.VD   = mean(E.VD(idx));
    end
    m.Vmin = min(E.Vmin(idx)); m.Vmax = max(E.Vmax(idx));
    m.Under = sum(E.Under(idx)); m.Over = sum(E.Over(idx)); m.Ovl = sum(E.Ovl(idx));
end

function sc = screen_score(m)
% Screening score: loss proxy with a heavy penalty for violations.
    if ~m.Conv, sc = Inf; else, sc = m.Loss + 1e3 * (m.Under + m.Over + m.Ovl); end
end

function c = cand_cols()
% Column map of the candidate matrices.
    c.names = {'DG1_Bus', 'DG2_Bus', 'DG1_MW', 'DG2_MW', 'WeightedDailyLoss_MWh', 'WeightedDailyQLoss_MVArh', ...
               'WeightedVoltageDeviation', 'WorstMinVoltage_pu', 'WorstMaxVoltage_pu', 'UnderVoltageBusHours', ...
               'OverVoltageBusHours', 'OverloadHours', 'Converged', 'Complete', 'Stage'};
    c.Bus1 = 1; c.Bus2 = 2; c.P1 = 3; c.P2 = 4; c.Loss = 5; c.Q = 6; c.VD = 7; c.Vmin = 8; c.Vmax = 9;
    c.Under = 10; c.Over = 11; c.Ovl = 12; c.Conv = 13; c.Complete = 14; c.Stage = 15; c.nCol = 15;
end

function row = make_row(buses, sizes, m, stage)
% One numeric candidate row (second DG = 0 for a single DG).
    c = cand_cols();
    b = [buses(:)' 0]; b = b(1:2); p = [sizes(:)' 0]; p = p(1:2);
    row = nan(1, c.nCol);
    row([c.Bus1 c.Bus2 c.P1 c.P2]) = [b p];
    row([c.Loss c.Q c.VD c.Vmin c.Vmax c.Under c.Over c.Ovl]) = ...
        [m.Loss m.Q m.VD m.Vmin m.Vmax m.Under m.Over m.Ovl];
    row([c.Conv c.Complete c.Stage]) = [m.Conv m.Complete stage];
end

function [pool, cnt, st] = try_add(ctx, pool, cnt, buses, sizes, stage, st)
% Full 96-flow evaluation of one candidate (skips duplicates, early rejection
% once a feasible incumbent exists) and adds it to the pool.
    c = cand_cols();
    b = [buses(:)' 0]; b = b(1:2); p = [sizes(:)' 0]; p = p(1:2);
    key = sprintf('%d_%d_%.3f_%.3f', b(1), b(2), p(1), p(2));
    if isKey(st.seen, key), return; end
    st.seen(key) = true;
    opt = struct('Points', ctx.fullPts, 'Store', false, 'EarlyReject', isfinite(st.bound), 'LossBound', st.bound);
    E = eval_design(ctx, buses, sizes, opt);
    st.nPF = st.nPF + E.NRun;
    if E.Rejected, st.nRej = st.nRej + 1; return; end
    row = make_row(buses, sizes, summarize_eval(ctx, E, true), stage);
    cnt = cnt + 1;
    if cnt > size(pool, 1), pool(end + size(pool, 1), :) = NaN; end
    pool(cnt, :) = row;
    if row(c.Conv) == 1 && row(c.Under) == 0 && row(c.Over) == 0 && row(c.Ovl) == 0 && row(c.Loss) < st.bound
        st.bound = row(c.Loss);
    end
end

function [order, feasible] = rank_rows(C)
% Ranking (see header). order: feasible designs first (lexicographic), then the
% remaining converged designs by violations, overloads and loss.
    c = cand_cols();
    ok = C(:, c.Complete) == 1 & C(:, c.Conv) == 1;
    feasible = ok & C(:, c.Under) == 0 & C(:, c.Over) == 0 & C(:, c.Ovl) == 0;
    order = zeros(0, 1);
    iF = find(feasible);
    if ~isempty(iF)
        kF = [round(C(iF, c.Loss), 3), round(C(iF, c.VD), 5), -round(C(iF, c.Vmin), 5), ...
              C(iF, c.Under), round(C(iF, c.Q), 3)];
        [~, s] = sortrows(kF); order = iF(s);
    end
    iI = find(ok & ~feasible);
    if ~isempty(iI)
        kI = [C(iI, c.Under) + C(iI, c.Over), C(iI, c.Ovl), round(C(iI, c.Loss), 3), ...
              round(C(iI, c.VD), 5), -round(C(iI, c.Vmin), 5)];
        [~, s] = sortrows(kI); order = [order; iI(s)];
    end
end

function g = size_grid(lo, hi, step)
% Coarse size grid lo:step:hi (hi always included).
    g = lo:step:(hi + 1e-9);
    if hi - g(end) > 1e-9, g(end + 1) = hi; end
    g = round(g, 3);
end

function g = fine_grid(seed, span, step, lo, hi)
% Fine size grid around a seed size, clipped to [lo, hi].
    g = seed + (-span:step:span);
    g = unique(round(g(g >= lo - 1e-9 & g <= hi + 1e-9), 3));
end

function [rating, th] = determine_ratings(ctx, EBase)
% Branch ratings: RATE_A if given; optional assumed rating; otherwise NaN.
    S = ctx.settings;
    rateA = ctx.mpc.branch(:, 6); inSvc = ctx.mpc.branch(:, 11) == 1;
    rating = nan(ctx.nBranch, 1);
    has = rateA > 0;
    rating(has) = rateA(has);
    useAssumed = isfield(S, 'UseAssumedBranchRatings') && S.UseAssumedBranchRatings;
    if useAssumed && ~all(has(inSvc))
        pf = max(max(EBase.S, [], 1), [], 3); pf = pf(:);
        margin = 1.25; floorMVA = 3.0;
        if isfield(S, 'BranchRatingMargin'), margin = S.BranchRatingMargin; end
        if isfield(S, 'BranchRatingFloorMVA'), floorMVA = S.BranchRatingFloorMVA; end
        assumed = max(margin * pf, floorMVA);
        use = ~has & inSvc;
        rating(use) = assumed(use);
        th.Mode = 'assumed';
        th.Note = 'RATE_A is zero for some branches; ASSUMED ratings are used there (not verified thermal limits).';
    elseif all(has(inSvc))
        th.Mode = 'RATE_A';
        th.Note = 'All in-service branches have RATE_A; overload is checked against RATE_A.';
    elseif any(has)
        th.Mode = 'partial';
        th.Note = 'Only some branches have RATE_A; overload is checked only for those.';
    else
        th.Mode = 'none';
        th.Note = 'RATE_A = 0 for all branches (no thermal limit data); thermal loading is NOT verified.';
    end
    th.Verified = all(has(inSvc));
    th.RateAGiven = has;
    th.AssumedUsed = strcmp(th.Mode, 'assumed');
end

function D = build_design(ctx, label, buses, sizes, E)
% Converts a stored full evaluation into the design struct expected by the main script.
    D.Label = label;
    D.DGBuses = reshape(buses, 1, []);
    D.DGSizesMW = reshape(sizes, 1, []);
    D.DGPowerFactor = ctx.settings.DGPowerFactor;
    for s = 1:4
        V = E.V(:, :, s); S = E.S(:, :, s);
        [vm, im] = min(V, [], 2);
        loading = S ./ ctx.rating';                                  % NaN where no rating
        under = sum(V < ctx.vLim(1) - 1e-9, 2); over = sum(V > ctx.vLim(2) + 1e-9, 2);
        ovlHours = sum(any(loading > 1 + 1e-9, 2));
        conv = all(E.Ok(:, s));
        sc.Converged = conv;
        sc.Feasible = conv && all(under == 0) && all(over == 0) && ovlHours == 0;
        sc.Ploss_MW = E.Ploss(:, s);
        sc.Qloss_MVAr = E.Qloss(:, s);
        sc.Vmin_pu = vm;
        sc.VminBus = ctx.busIds(im);
        sc.Vmax_pu = max(V, [], 2);
        sc.VoltageDeviation = sum(abs(V - 1), 2);
        sc.Voltage_pu = V;
        sc.BranchS_MVA = S;
        sc.BranchLoading_pu = loading;
        sc.UnderBusHours = sum(under); sc.OverBusHours = sum(over); sc.OverloadHours = ovlHours;
        sc.DailyLoss_MWh = sum(E.Ploss(:, s)) * ctx.dt;
        sc.DailyQLoss_MVArh = sum(E.Qloss(:, s)) * ctx.dt;
        sc.ThermalVerified = false;                                  % set below from the rating status
        if s == 1, D.Scenario = sc; else, D.Scenario(s) = sc; end %#ok<AGROW>
    end
    verified = all(ctx.rating(ctx.mpc.branch(:, 11) == 1) > 0) && ~any(isnan(ctx.rating(ctx.mpc.branch(:, 11) == 1)));
    for s = 1:4, D.Scenario(s).ThermalVerified = verified; end
end

function T = pool_table(pool, order, feasible)
% Ranked candidate table (best first).
    c = cand_cols();
    P = pool(order, :);
    T = array2table(P, 'VariableNames', c.names);
    T.Feasible = feasible(order);
    T = [table((1:numel(order))', 'VariableNames', {'Rank'}), T];
end

function T = criteria_table(pool, feasible)
% Best design for each individual criterion (feasible set if not empty).
    c = cand_cols();
    ok = pool(:, c.Complete) == 1 & pool(:, c.Conv) == 1;
    if any(feasible), idx = find(feasible); else, idx = find(ok); end
    names = {'Min active power loss'; 'Min voltage deviation'; 'Max of minimum voltage'; ...
             'Min undervoltage buses'; 'Min reactive power loss'};
    keys = {pool(idx, c.Loss), pool(idx, c.VD), -pool(idx, c.Vmin), pool(idx, c.Under), pool(idx, c.Q)};
    rows = nan(numel(names), c.nCol);
    for i = 1:numel(names)
        [~, s] = sortrows([round(keys{i}, 5), round(pool(idx, c.Loss), 3)]);
        rows(i, :) = pool(idx(s(1)), :);
    end
    T = [table(names, 'VariableNames', {'Criterion'}), array2table(rows, 'VariableNames', c.names)];
    T.FeasibleSetUsed = repmat(any(feasible), numel(names), 1);
end