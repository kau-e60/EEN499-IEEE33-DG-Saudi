function StudyResults = Saudi_IEEE33_Main
% SAUDI_IEEE33_MAIN  Main controller of the Saudi IEEE 33-bus DG study.
%
%   StudyResults = Saudi_IEEE33_Main      (type  Saudi_IEEE33_Main  to run)
%
%   Three-file project (all in the same folder):
%     Saudi_IEEE33_Main.m           this file: checks, settings, tables, figures
%     Saudi_IEEE33_LoadProfiles.m   Profiles = Saudi_IEEE33_LoadProfiles(mpc0)
%     Saudi_IEEE33_Optimization.m   Results  = Saudi_IEEE33_Optimization(mpc0, Profiles, Settings)
%
%   Workflow: MATPOWER check -> project case33bw.m -> network validation ->
%   nominal base-case check -> load profiles -> four scenarios -> Settings ->
%   optimization -> tables -> figures (only if Settings.CreateFigures) ->
%   StudyResults.
%
%   Rules: case33bw.m is never modified. One DG design (one-DG and two-DG) is
%   evaluated over all four Saudi scenarios; it is not re-selected per
%   scenario. No optimization algorithm and no load-profile data are in this
%   file. All local functions below are closed with "end"; there are no nested
%   functions. Compatible with MATLAB R2021a, no parallel features.
%
%   case33bw lists 37 branches: 32 in-service lines + 5 open tie lines
%   (status = 0). RATE_A = 0, so thermal limits are NOT verified; branch
%   apparent power is reported and loading is NaN unless the optimization is
%   told to use assumed ratings (Settings.UseAssumedBranchRatings).

mainTimer = tic;
StudyResults = struct();
logmsg('Saudi IEEE 33-bus DG study started (%s).', datestr(now, 'yyyy-mm-dd HH:MM'));

try
    %% 1. MATPOWER CHECK ----------------------------------------------------
    logmsg('Step 1/10: checking MATPOWER installation...');
    requiredFcns = {'runpf', 'loadcase', 'mpoption', 'ext2int'};
    isFound = false(size(requiredFcns));
    for k = 1:numel(requiredFcns)
        isFound(k) = any(exist(requiredFcns{k}, 'file') == [2 6]);
    end
    if ~all(isFound)
        error('Saudi:MatpowerMissing', ['MATPOWER function(s) not found: %s.\n' ...
              'Install MATPOWER and run install_matpower / addpath(genpath(<matpower folder>)).'], ...
              strjoin(requiredFcns(~isFound), ', '));
    end
    matpowerVersion = 'unknown';
    try
        matpowerVersion = char(string(mpver));
    catch
        matpowerVersion = 'unknown';
    end
    logmsg('MATPOWER found (runpf: %s), version: %s', which('runpf'), matpowerVersion);

    %% 2. PROJECT COPY OF case33bw.m ---------------------------------------
    logmsg('Step 2/10: locating case33bw.m...');
    projectDir = fileparts(mfilename('fullpath'));
    if isempty(projectDir), projectDir = pwd; end
    localCase = fullfile(projectDir, 'case33bw.m');
    caseFiles = which('case33bw', '-all');
    if isfile(localCase) && (isempty(caseFiles) || ~strcmpi(caseFiles{1}, localCase))
        addpath(projectDir, '-begin');          % project copy takes priority
        rehash;
        caseFiles = which('case33bw', '-all');
    end
    fprintf('\n>> which case33bw -all\n');
    which case33bw -all
    fprintf('\n');
    if isempty(caseFiles)
        error('Saudi:CaseMissing', 'case33bw.m was not found on the MATLAB path.');
    end
    if numel(caseFiles) > 1
        warning('Saudi:MultipleCase33bw', ...
            ['%d copies of case33bw.m are on the path. Using the first one:\n  %s\n' ...
             'The other copies are shadowed and ignored.'], numel(caseFiles), caseFiles{1});
    end
    selectedCaseFile = caseFiles{1};
    logmsg('Using case file: %s', selectedCaseFile);

    %% 3. LOAD AND VALIDATE NETWORK ----------------------------------------
    logmsg('Step 3/10: loading and validating the IEEE 33-bus network...');
    mpc0 = loadcase('case33bw');
    NetworkCheck = validate_network(mpc0);
    nBus = NetworkCheck.nBus;
    nBranch = NetworkCheck.nBranch;
    peakLoadMW = NetworkCheck.totalPdMW;
    peakLoadMVAr = NetworkCheck.totalQdMVAr;
    logmsg(['Network OK: %d buses, %d branches listed (%d in service, %d open tie lines), slack bus %d, ' ...
            'load %.3f MW + j%.3f MVAr, radial = %d.'], nBus, nBranch, NetworkCheck.nActiveBranch, ...
            nBranch - NetworkCheck.nActiveBranch, NetworkCheck.slackBus, peakLoadMW, peakLoadMVAr, ...
            NetworkCheck.isRadial);

    %% 4. NOMINAL BASE-CASE CHECK ------------------------------------------
    logmsg('Step 4/10: nominal base-case power flow...');
    mpopt = mpoption('verbose', 0, 'out.all', 0);
    resNominal = runpf(mpc0, mpopt);
    if ~resNominal.success
        error('Saudi:NominalPFFailed', 'Nominal power flow of case33bw did not converge.');
    end
    NominalCheck.PlossKW   = 1e3 * sum(resNominal.branch(:, 14) + resNominal.branch(:, 16));
    NominalCheck.QlossKVAr = 1e3 * sum(resNominal.branch(:, 15) + resNominal.branch(:, 17));
    [NominalCheck.Vmin, iMin] = min(resNominal.bus(:, 8));
    NominalCheck.VminBus = resNominal.bus(iMin, 1);
    NominalCheck.Vmax = max(resNominal.bus(:, 8));
    NominalCheck.UndervoltageBuses = sum(resNominal.bus(:, 8) < 0.95);
    refLossKW = 202.67; refVmin = 0.9131; refBus = 18;      % widely published IEEE 33-bus values
    NominalCheck.Reference = struct('PlossKW', refLossKW, 'Vmin', refVmin, 'VminBus', refBus);
    fprintf('   Nominal loss      : %.2f kW / %.2f kVAr (published: %.2f kW)\n', ...
            NominalCheck.PlossKW, NominalCheck.QlossKVAr, refLossKW);
    fprintf('   Minimum voltage   : %.4f p.u. at bus %d (published: %.4f at bus %d)\n', ...
            NominalCheck.Vmin, NominalCheck.VminBus, refVmin, refBus);
    fprintf('   Maximum voltage   : %.4f p.u.; buses below 0.95 p.u.: %d\n', ...
            NominalCheck.Vmax, NominalCheck.UndervoltageBuses);
    if abs(NominalCheck.PlossKW - refLossKW) / refLossKW > 0.03 || abs(NominalCheck.Vmin - refVmin) > 0.005
        warning('Saudi:NominalMismatch', ['Nominal results differ from the published IEEE 33-bus values ' ...
                'by more than the tolerance. Check that case33bw.m is the intended, unmodified copy.']);
    end

    %% 5. LOAD PROFILES (existing helper function) -------------------------
    logmsg('Step 5/10: building Saudi load profiles...');
    if exist('Saudi_IEEE33_LoadProfiles', 'file') ~= 2
        error('Saudi:HelperMissing', 'Saudi_IEEE33_LoadProfiles.m was not found on the path.');
    end
    Profiles = Saudi_IEEE33_LoadProfiles(mpc0);
    require_fields(Profiles, {'ScenarioNames', 'Hours', 'Multipliers'}, 'Profiles');

    %% 6. FOUR SAUDI SCENARIOS ---------------------------------------------
    logmsg('Step 6/10: preparing the four Saudi scenarios...');
    scenarioNames = {'Summer Weekday'; 'Summer Weekend'; 'Winter Weekday'; 'Winter Weekend'};
    scenarioIds   = {'SummerWeekday'; 'SummerWeekend'; 'WinterWeekday'; 'WinterWeekend'};
    profNames = cellstr(string(Profiles.ScenarioNames(:)));
    if numel(Profiles.Hours) ~= 24 || ~isequal(size(Profiles.Multipliers), [24 numel(profNames)])
        error('Saudi:BadProfiles', 'Profiles.Multipliers must be 24 x nScenarios with 24 hourly values.');
    end
    scenIdx = zeros(4, 1);
    for s = 1:4
        k = find(strcmpi(strtrim(profNames), scenarioNames{s}), 1);
        if isempty(k)
            error('Saudi:BadProfiles', 'Profile "%s" is missing from Profiles.ScenarioNames.', scenarioNames{s});
        end
        scenIdx(s) = k;
    end
    Profiles.ScenarioNames = scenarioNames;                  % enforce the standard order
    Profiles.Multipliers   = Profiles.Multipliers(:, scenIdx);
    Profiles.Hours         = Profiles.Hours(:);
    if any(~isfinite(Profiles.Multipliers(:))) || any(Profiles.Multipliers(:) <= 0)
        error('Saudi:BadProfiles', 'Load multipliers must be finite and positive.');
    end
    if isfield(Profiles, 'DefaultWeights') && numel(Profiles.DefaultWeights) == numel(profNames)
        scenWeights = Profiles.DefaultWeights(:)';
        scenWeights = scenWeights(scenIdx);
    else
        scenWeights = 0.5 * [5/7, 2/7, 5/7, 2/7];            % assumption: 50/50 seasons, 5/7 weekdays
    end
    scenWeights = scenWeights / sum(scenWeights);
    Scenarios = struct('Name', scenarioNames, 'Id', scenarioIds, ...
        'Multipliers', mat2cell(Profiles.Multipliers, 24, ones(1, 4))', ...
        'Weight', num2cell(scenWeights(:)), ...
        'DemandMW', mat2cell(peakLoadMW * Profiles.Multipliers, 24, ones(1, 4))');
    for s = 1:4
        fprintf('   %-15s weight %.3f | multiplier %.2f-%.2f | peak %.3f MW\n', Scenarios(s).Name, ...
            Scenarios(s).Weight, min(Scenarios(s).Multipliers), max(Scenarios(s).Multipliers), ...
            max(Scenarios(s).DemandMW));
    end

    %% 7. SETTINGS ---------------------------------------------------------
    Settings = struct();
    Settings.VoltageLimits        = [0.95 1.05];             % p.u.
    Settings.DGPowerFactor        = 0.95;                    % lagging (injects P and Q)
    Settings.DGSizeLimitsMW       = [0.10 3.00];             % per DG [min max]
    Settings.DGMaxTotalFraction   = 1.00;                    % total DG <= fraction x nominal peak MW
    Settings.CoarseStepMW         = 0.30;                    % coarse search step
    Settings.FineStepMW           = 0.05;                    % fine search step
    Settings.FineSpanMW           = 0.20;                    % +/- window around coarse optimum
    Settings.OneDGShortlistSize   = 25;                      % one-DG candidates promoted to full evaluation
    Settings.TwoDGShortlistSize   = 300;                     % two-DG candidates promoted to full evaluation
    Settings.TwoDGRefineCount     = 5;                       % designs refined with the fine step
    Settings.ScenarioWeights      = scenWeights(:)';         % 1 x 4, sums to 1
    Settings.ScenarioNames        = scenarioNames';
    Settings.CandidateBuses       = setdiff(mpc0.bus(:, 1)', mpc0.bus(mpc0.bus(:, 2) == 3, 1)');
    Settings.TimeStepHours        = 1;
    Settings.UseAssumedBranchRatings = false;                % case33bw has RATE_A = 0: no thermal check
    Settings.BranchRatingMargin   = 1.25;                    % used only if assumed ratings are enabled
    Settings.BranchRatingFloorMVA = 3.0;                     % used only if assumed ratings are enabled
    Settings.CriteriaPriority     = {'Min active power loss'; 'Voltage within limits'; ...
        'Min voltage deviation'; 'Max minimum voltage'; 'Min undervoltage buses'; ...
        'Min reactive power loss'; 'No branch overload'};
    Settings.MatpowerOptions      = mpopt;
    Settings.RunReferenceLoadComparison = false;             % old comparison: OFF by default
    Settings.QuickMode            = false;                   % true = coarse, fast test run
    Settings.CreateFigures        = true;                    % figures only after optimization
    Settings.SaveFigures          = true;                    % save PNG/PDF figures after optimization
    Settings.SaveTables            = true;                    % save CSV/MAT tables after optimization
    Settings.FigureFolder          = fullfile(projectDir, 'figures');
    Settings.TableFolder           = fullfile(projectDir, 'tables');
    Settings.Verbose              = true;
    if Settings.SaveFigures && ~exist(Settings.FigureFolder, 'dir'), mkdir(Settings.FigureFolder); end
    if Settings.SaveTables && ~exist(Settings.TableFolder, 'dir'), mkdir(Settings.TableFolder); end
    if Settings.QuickMode
        Settings.CoarseStepMW = 0.60; Settings.FineStepMW = 0.20; Settings.FineSpanMW = 0.40;
        Settings.OneDGShortlistSize = 8; Settings.TwoDGShortlistSize = 40; Settings.TwoDGRefineCount = 1;
        logmsg('QuickMode ON: coarse search settings are used (results are indicative only).');
    end
    assert(Settings.VoltageLimits(1) < Settings.VoltageLimits(2), 'Invalid voltage limits.');
    assert(Settings.DGPowerFactor > 0 && Settings.DGPowerFactor <= 1, 'DG power factor must be in (0,1].');
    assert(Settings.FineStepMW <= Settings.CoarseStepMW, 'Fine step must not exceed coarse step.');

    %% 8. OPTIMIZATION (existing helper function) --------------------------
    logmsg('Step 7/10: running the optimization (this can take several minutes)...');
    if exist('Saudi_IEEE33_Optimization', 'file') ~= 2
        error('Saudi:HelperMissing', 'Saudi_IEEE33_Optimization.m was not found on the path.');
    end
    optTimer = tic;
    Results = Saudi_IEEE33_Optimization(mpc0, Profiles, Settings);
    optSeconds = toc(optTimer);
    logmsg('Optimization finished in %.1f min.', optSeconds / 60);
    validate_results(Results, Settings, nBus, nBranch);
    if Results.ThermalLimits.Verified
        thermalText = 'Branch thermal limits were checked against RATE_A.';
    else
        thermalText = ['THERMAL LIMITS NOT VERIFIED: ' Results.ThermalLimits.Note];
    end
    fprintf('\n*** %s\n', thermalText);

    %% 9. TABLES AND DISPLAY -----------------------------------------------
    logmsg('Step 8/10: organising results and comparison tables...');
    designIds    = {'Base', 'OneDG', 'TwoDG'};
    designLabels = {'Base case', 'One DG', 'Two DGs'};
    Designs = struct('Base', Results.Base, 'OneDG', Results.OneDG, 'TwoDG', Results.TwoDG);

    SummaryByDesign = struct();
    for d = 1:3
        SummaryByDesign.(designIds{d}) = summarize_design(Designs.(designIds{d}), designLabels{d}, ...
                                                          Scenarios, Settings, Results.ThermalLimits.Verified);
    end
    BaseCaseTable   = SummaryByDesign.Base;
    ComparisonTable = [SummaryByDesign.Base; SummaryByDesign.OneDG; SummaryByDesign.TwoDG];

    DGDesignTable = table({'One DG'; 'Two DGs'}, ...
        {dg_string(Designs.OneDG.DGBuses); dg_string(Designs.TwoDG.DGBuses)}, ...
        {dg_string(Designs.OneDG.DGSizesMW, '%.3f'); dg_string(Designs.TwoDG.DGSizesMW, '%.3f')}, ...
        [sum(Designs.OneDG.DGSizesMW); sum(Designs.TwoDG.DGSizesMW)], ...
        100 * [sum(Designs.OneDG.DGSizesMW); sum(Designs.TwoDG.DGSizesMW)] / peakLoadMW, ...
        repmat(Settings.DGPowerFactor, 2, 1), ...
        'VariableNames', {'Design', 'DG_Buses', 'DG_Sizes_MW', 'TotalDG_MW', 'Penetration_pct_of_peak', 'PowerFactor'});

    ImprovementTable = table();
    for d = 2:3
        T = SummaryByDesign.(designIds{d});
        B = SummaryByDesign.Base;
        imp = table(T.Scenario, T.Design, ...
            100 * (B.DailyLoss_MWh - T.DailyLoss_MWh) ./ B.DailyLoss_MWh, ...
            100 * (B.DailyQLoss_MVArh - T.DailyQLoss_MVArh) ./ B.DailyQLoss_MVArh, ...
            T.MinVoltage_pu - B.MinVoltage_pu, ...
            B.UnderVoltageBusHours - T.UnderVoltageBusHours, ...
            100 * (B.MeanVoltageDeviation - T.MeanVoltageDeviation) ./ B.MeanVoltageDeviation, ...
            'VariableNames', {'Scenario', 'Design', 'ActiveLossReduction_pct', 'ReactiveLossReduction_pct', ...
            'MinVoltageGain_pu', 'UnderVoltageBusHoursRemoved', 'VoltageDeviationReduction_pct'});
        ImprovementTable = [ImprovementTable; imp]; %#ok<AGROW>
    end

    w = Settings.ScenarioWeights(:);
    OverallTable = table();
    for d = 1:3
        T = SummaryByDesign.(designIds{d});
        row = table(designLabels(d), sum(w .* T.DailyLoss_MWh), sum(w .* T.DailyQLoss_MVArh), ...
            sum(w .* T.MeanVoltageDeviation), min(T.MinVoltage_pu), max(T.MaxVoltage_pu), ...
            sum(w .* T.UnderVoltageBusHours), max(T.MaxBranchS_MVA), all(T.Feasible), ...
            'VariableNames', {'Design', 'WeightedDailyLoss_MWh', 'WeightedDailyQLoss_MVArh', ...
            'WeightedVoltageDeviation', 'WorstMinVoltage_pu', 'WorstMaxVoltage_pu', ...
            'WeightedUnderVoltageBusHours', 'PeakBranchS_MVA', 'FeasibleInAllScenarios'});
        OverallTable = [OverallTable; row]; %#ok<AGROW>
    end
    OverallTable.WeightedLossReduction_pct = 100 * (OverallTable.WeightedDailyLoss_MWh(1) - ...
        OverallTable.WeightedDailyLoss_MWh) / OverallTable.WeightedDailyLoss_MWh(1);

    FeasibilityTable = table(scenarioNames, SummaryByDesign.Base.Feasible, ...
        SummaryByDesign.OneDG.Feasible, SummaryByDesign.TwoDG.Feasible, ...
        'VariableNames', {'Scenario', 'BaseCase', 'OneDG', 'TwoDGs'});

    BranchPeakS = table((1:nBranch)', mpc0.branch(:, 1), mpc0.branch(:, 2), mpc0.branch(:, 11), ...
        Results.BranchRatingMVA(:), 'VariableNames', {'Branch', 'FromBus', 'ToBus', 'InService', 'Rating_MVA'});
    for d = 1:3
        for s = 1:4
            vn = sprintf('%s_%s_MVA', designIds{d}, scenarioIds{s});
            BranchPeakS.(vn) = max(Designs.(designIds{d}).Scenario(s).BranchS_MVA, [], 1)';
        end
    end

    HourlyTables = struct();
    VoltageTables = struct();
    for d = 1:3
        for s = 1:4
            HourlyTables.(designIds{d}).(scenarioIds{s}) = hourly_table( ...
                Designs.(designIds{d}).Scenario(s), Scenarios(s), Profiles.Hours);
            V = Designs.(designIds{d}).Scenario(s).Voltage_pu;
%edit:
            if size(V, 2) ~= numel(Profiles.Hours) && size(V, 1) == numel(Profiles.Hours)
    V = V.';
end
VT = array2table(V, 'VariableNames', compose('Hour_%02d', Profiles.Hours(:).'));
            VT.Bus = (1:nBus)';
            VT = movevars(VT, 'Bus', 'Before', 1);
            VoltageTables.(designIds{d}).(scenarioIds{s}) = VT;
        end
    end

    fprintf('\n================ BASE CASE (no DG) - four Saudi scenarios ================\n');
    disp(BaseCaseTable);
    fprintf('\n================ FINAL DG DESIGNS (same design in all scenarios) ================\n');
    disp(DGDesignTable);
    fprintf('\n================ ONE DG - four Saudi scenarios ================\n');
    disp(SummaryByDesign.OneDG);
    fprintf('\n================ TWO DGs - four Saudi scenarios ================\n');
    disp(SummaryByDesign.TwoDG);
    fprintf('\n================ IMPROVEMENT VERSUS BASE CASE ================\n');
    disp(ImprovementTable);
    fprintf('\n================ SCENARIO-WEIGHTED OVERALL COMPARISON ================\n');
    disp(OverallTable);
    fprintf('\n================ FEASIBILITY (voltage 0.95-1.05 p.u. at all buses/hours; thermal: see note) ================\n');
    disp(FeasibilityTable);
    fprintf('\n================ BRANCH APPARENT POWER (peak over 24 h, MVA) ================\n');
    disp(BranchPeakS);
    if isfield(Results, 'Search') && isstruct(Results.Search)
        sf = fieldnames(Results.Search);
        for k = 1:numel(sf)
            searchTbl = Results.Search.(sf{k});
            if istable(searchTbl)
                fprintf('\n---- Search table: %s (top %d rows) ----\n', sf{k}, min(10, height(searchTbl)));
                disp(searchTbl(1:min(10, height(searchTbl)), :));
            end
        end
    end

    %% 10. FIGURES (only after optimization, only if requested) ------------
    StudyResults.Tables = struct('BaseCase', BaseCaseTable, 'DGDesign', DGDesignTable, ...
        'OneDG', SummaryByDesign.OneDG, 'TwoDG', SummaryByDesign.TwoDG, 'Comparison', ComparisonTable, ...
        'Improvement', ImprovementTable, 'Overall', OverallTable, 'Feasibility', FeasibilityTable, ...
        'BranchPeakS', BranchPeakS, 'Hourly', HourlyTables, 'BusVoltage24h', VoltageTables);
    StudyResults.Scenarios = Scenarios;
    StudyResults.Designs = Designs;
    StudyResults.Profiles = Profiles;
    FigureHandles = gobjects(0);
    if Settings.CreateFigures
        logmsg('Step 9/10: creating paper-style figures...');
        FigureHandles = make_figures(StudyResults, Settings, nBus);
    else
        logmsg('Step 9/10: figures skipped (Settings.CreateFigures = false).');
    end

    if Settings.SaveTables
        if isfield(Profiles, 'Tables')
            if isfield(Profiles.Tables, 'Multipliers')
                writetable(Profiles.Tables.Multipliers, fullfile(Settings.TableFolder, 'Saudi_Hourly_Load_Multipliers.csv'));
            end
            if isfield(Profiles.Tables, 'NationalGW')
                writetable(Profiles.Tables.NationalGW, fullfile(Settings.TableFolder, 'Saudi_National_Load_Shapes_GW.csv'));
            end
            if isfield(Profiles.Tables, 'Summary')
                writetable(Profiles.Tables.Summary, fullfile(Settings.TableFolder, 'Saudi_Profile_Summary.csv'));
            end
        end
        writetable(OverallTable, fullfile(Settings.TableFolder, 'Final_Comparison.csv'));
        writetable(DGDesignTable, fullfile(Settings.TableFolder, 'Final_DG_Designs.csv'));
        writetable(ImprovementTable, fullfile(Settings.TableFolder, 'Scenario_Improvements.csv'));
        writetable(BranchPeakS, fullfile(Settings.TableFolder, 'Branch_Peak_Apparent_Power.csv'));
        for d = 1:3
            for s = 1:4
                writetable(HourlyTables.(designIds{d}).(scenarioIds{s}), ...
                    fullfile(Settings.TableFolder, sprintf('%s_%s_Hourly.csv', designIds{d}, scenarioIds{s})));
                writetable(VoltageTables.(designIds{d}).(scenarioIds{s}), ...
                    fullfile(Settings.TableFolder, sprintf('%s_%s_BusVoltage24h.csv', designIds{d}, scenarioIds{s})));
            end
        end
    end

    %% 11. STORE EVERYTHING IN StudyResults --------------------------------
    logmsg('Step 10/10: storing outputs in StudyResults...');
    StudyResults.Meta = struct('Date', datestr(now), 'MatlabVersion', version, ...
        'MatpowerVersion', matpowerVersion, 'OptimizationSeconds', optSeconds, 'TotalSeconds', toc(mainTimer));
    StudyResults.Paths = struct('CaseFileUsed', selectedCaseFile, 'AllCase33bwOnPath', {caseFiles}, ...
        'ProjectFolder', projectDir);
    StudyResults.Network = struct('Case', mpc0, 'Validation', NetworkCheck, 'Nominal', NominalCheck);
    StudyResults.Settings = Settings;
    StudyResults.Results = Results;
    StudyResults.ThermalNote = thermalText;
    StudyResults.Figures = FigureHandles;
    StudyResults.Meta.TotalSeconds = toc(mainTimer);

    % Save the complete result object only after every field has been stored.
    if Settings.SaveTables
        save(fullfile(Settings.TableFolder, 'Saudi_IEEE33_AllResults.mat'), 'StudyResults', '-v7.3');
    end

    fprintf('\n============================== FINAL SUMMARY ==============================\n');
    fprintf('One DG : bus %s, %s MW\n', dg_string(Designs.OneDG.DGBuses), dg_string(Designs.OneDG.DGSizesMW, '%.3f'));
    fprintf('Two DGs: buses %s, %s MW\n', dg_string(Designs.TwoDG.DGBuses), dg_string(Designs.TwoDG.DGSizesMW, '%.3f'));
    fprintf('Weighted active-loss reduction: one DG %.1f %%, two DGs %.1f %%\n', ...
            OverallTable.WeightedLossReduction_pct(2), OverallTable.WeightedLossReduction_pct(3));
    fprintf('Voltage-feasible in all scenarios: base %d, one DG %d, two DGs %d\n', ...
            OverallTable.FeasibleInAllScenarios(1), OverallTable.FeasibleInAllScenarios(2), ...
            OverallTable.FeasibleInAllScenarios(3));
    fprintf('%s\n', thermalText);
    logmsg('Done in %.1f min. All outputs are stored in "StudyResults".', toc(mainTimer) / 60);

catch ME
    fprintf(2, '\n*** Saudi IEEE 33-bus study stopped: %s\n', ME.message);
    fprintf(2, '    Identifier: %s\n', ME.identifier);
    for k = 1:min(5, numel(ME.stack))
        fprintf(2, '    at %s (line %d)\n', ME.stack(k).name, ME.stack(k).line);
    end
    rethrow(ME);
end
end

%% ========================= LOCAL FUNCTIONS ================================
function logmsg(fmt, varargin)
% Timestamped progress message.
    fprintf('[%s] %s\n', datestr(now, 'HH:MM:SS'), sprintf(fmt, varargin{:}));
end

function s = dg_string(values, fmt)
% Converts a numeric vector to a comma-separated string ('-' when empty).
    if nargin < 2, fmt = '%d'; end
    if isempty(values)
        s = '-';
    else
        s = strjoin(arrayfun(@(x) sprintf(fmt, x), values(:)', 'UniformOutput', false), ', ');
    end
end

function require_fields(S, names, label)
% Errors if a struct is missing required fields.
    if ~isstruct(S)
        error('Saudi:BadStruct', '%s must be a struct.', label);
    end
    missing = names(~isfield(S, names));
    if ~isempty(missing)
        error('Saudi:MissingField', '%s is missing field(s): %s', label, strjoin(missing, ', '));
    end
end

function rep = validate_network(mpc)
% Hard checks on the IEEE 33-bus case (32 in-service branches + 5 open ties).
    nBus = size(mpc.bus, 1);
    nBranch = size(mpc.branch, 1);
    inService = mpc.branch(:, 11) == 1;
    nActive = nnz(inService);
    if nBus ~= 33 || nActive ~= 32
        error('Saudi:BadNetwork', 'Expected 33 buses / 32 in-service branches, found %d / %d (of %d listed).', ...
              nBus, nActive, nBranch);
    end
    if ~isequal(mpc.bus(:, 1), (1:nBus)')
        error('Saudi:BadNetwork', 'Bus numbers must be 1..33 in ascending order.');
    end
    slack = find(mpc.bus(:, 2) == 3);
    if numel(slack) ~= 1
        error('Saudi:BadNetwork', 'Exactly one slack (reference) bus is required.');
    end
    if size(mpc.gen, 1) ~= 1 || mpc.gen(1, 1) ~= slack
        error('Saudi:BadNetwork', 'The base network must have a single generator at the slack bus.');
    end
    G = graph(mpc.branch(inService, 1), mpc.branch(inService, 2), [], nBus);
    isRadial = max(conncomp(G)) == 1 && nActive == nBus - 1;
    if ~isRadial
        error('Saudi:BadNetwork', 'Network is not a connected radial feeder.');
    end
    rep.nBus = nBus;
    rep.nBranch = nBranch;
    rep.nActiveBranch = nActive;
    rep.slackBus = mpc.bus(slack, 1);
    rep.totalPdMW = sum(mpc.bus(:, 3));
    rep.totalQdMVAr = sum(mpc.bus(:, 4));
    rep.baseMVA = mpc.baseMVA;
    rep.baseKV = mpc.bus(1, 10);
    rep.isRadial = isRadial;
    rep.hasRateA = any(mpc.branch(:, 6) > 0);
    if abs(rep.totalPdMW - 3.715) > 0.02 || abs(rep.totalQdMVAr - 2.300) > 0.02
        warning('Saudi:LoadMismatch', 'Total load (%.3f MW, %.3f MVAr) differs from the standard 3.715 MW, 2.300 MVAr.', ...
                rep.totalPdMW, rep.totalQdMVAr);
    end
    if abs(rep.baseMVA - 10) > 1e-9 || abs(rep.baseKV - 12.66) > 1e-6
        warning('Saudi:BaseMismatch', 'Base values (%.1f MVA, %.2f kV) differ from 10 MVA, 12.66 kV.', ...
                rep.baseMVA, rep.baseKV);
    end
end

function validate_results(R, Settings, nBus, nBranch)
% Checks the output contract of Saudi_IEEE33_Optimization and the same-design rule.
    require_fields(R, {'Base', 'OneDG', 'TwoDG', 'BranchRatingMVA', 'ThermalLimits'}, 'Results');
    require_fields(R.ThermalLimits, {'Verified', 'Note'}, 'Results.ThermalLimits');
    names = {'Base', 'OneDG', 'TwoDG'};
    scFields = {'Converged', 'Feasible', 'Ploss_MW', 'Qloss_MVAr', 'Vmin_pu', 'VminBus', 'Vmax_pu', ...
                'VoltageDeviation', 'Voltage_pu', 'BranchS_MVA', 'BranchLoading_pu'};
    for d = 1:3
        D = R.(names{d});
        require_fields(D, {'Label', 'DGBuses', 'DGSizesMW', 'Scenario'}, ['Results.' names{d}]);
        if numel(D.Scenario) ~= 4
            error('Saudi:BadResults', 'Results.%s.Scenario must have 4 elements.', names{d});
        end
        for s = 1:4
            require_fields(D.Scenario(s), scFields, sprintf('Results.%s.Scenario(%d)', names{d}, s));
            if ~isequal(size(D.Scenario(s).Voltage_pu), [24 nBus]) || ...
               ~isequal(size(D.Scenario(s).BranchS_MVA), [24 nBranch]) || ...
               ~isequal(size(D.Scenario(s).BranchLoading_pu), [24 nBranch])
                error('Saudi:BadResults', 'Results.%s.Scenario(%d) has wrong array sizes.', names{d}, s);
            end
        end
    end
    if ~isempty(R.Base.DGBuses)
        error('Saudi:BadResults', 'Base case must not contain DGs.');
    end
    if numel(R.OneDG.DGBuses) ~= 1 || numel(R.TwoDG.DGBuses) ~= 2 || numel(unique(R.TwoDG.DGBuses)) ~= 2
        error('Saudi:BadResults', 'OneDG needs 1 bus; TwoDG needs 2 different buses.');
    end
    allDG = [R.OneDG.DGBuses(:); R.TwoDG.DGBuses(:)];
    if any(~ismember(allDG, Settings.CandidateBuses))
        error('Saudi:BadResults', 'A DG was placed on the slack bus or a non-existent bus.');
    end
    sizes = [R.OneDG.DGSizesMW(:); R.TwoDG.DGSizesMW(:)];
    if any(sizes < Settings.DGSizeLimitsMW(1) - 1e-9 | sizes > Settings.DGSizeLimitsMW(2) + 1e-9)
        warning('Saudi:DGSizeLimit', 'A DG size lies outside Settings.DGSizeLimitsMW.');
    end
end

function T = summarize_design(D, label, Scenarios, Settings, thermalVerified)
% One table (4 rows, one per scenario) of metrics recomputed from hourly data.
    vLim = Settings.VoltageLimits;
    dt = Settings.TimeStepHours;
    n = numel(Scenarios);
    Scenario = cell(n, 1);
    Design = repmat({label}, n, 1);
    DG_Buses = repmat({dg_string(D.DGBuses)}, n, 1);
    DG_Sizes_MW = repmat({dg_string(D.DGSizesMW, '%.3f')}, n, 1);
    m = nan(n, 12);
    feas = false(n, 1);
    conv = false(n, 1);
    for s = 1:n
        S = D.Scenario(s);
        Scenario{s} = Scenarios(s).Name;
        [vmin, ih] = min(S.Vmin_pu);
        under = sum(S.Voltage_pu(:) < vLim(1) - 1e-9);
        over  = sum(S.Voltage_pu(:) > vLim(2) + 1e-9);
        ovlHours = sum(any(S.BranchLoading_pu > 1 + 1e-9, 2));     % NaN loading -> no overload claimed
        conv(s) = logical(S.Converged);
        feas(s) = conv(s) && under == 0 && over == 0 && ovlHours == 0;
        if feas(s) ~= logical(S.Feasible)
            warning('Saudi:FeasibilityMismatch', ...
                'Feasibility flag of "%s" (%s) differs from the main-script recomputation.', label, Scenarios(s).Name);
        end
        m(s, :) = [sum(S.Ploss_MW) * dt, sum(S.Qloss_MVAr) * dt, 1e3 * max(S.Ploss_MW), ...
                   mean(S.VoltageDeviation), vmin, S.VminBus(ih), max(S.Vmax_pu), under, over, ...
                   max(S.BranchS_MVA(:)), 100 * max(S.BranchLoading_pu(:)), ovlHours];
    end
    ThermalVerified = repmat(logical(thermalVerified), n, 1);
    T = table(Scenario, Design, DG_Buses, DG_Sizes_MW, m(:, 1), m(:, 2), m(:, 3), m(:, 4), m(:, 5), ...
        m(:, 6), m(:, 7), m(:, 8), m(:, 9), m(:, 10), m(:, 11), m(:, 12), conv, feas, ThermalVerified, ...
        'VariableNames', {'Scenario', 'Design', 'DG_Buses', 'DG_Sizes_MW', 'DailyLoss_MWh', ...
        'DailyQLoss_MVArh', 'PeakLoss_kW', 'MeanVoltageDeviation', 'MinVoltage_pu', 'MinVoltageBus', ...
        'MaxVoltage_pu', 'UnderVoltageBusHours', 'OverVoltageBusHours', 'MaxBranchS_MVA', ...
        'MaxBranchLoading_pct', 'OverloadHours', 'Converged', 'Feasible', 'ThermalVerified'});
end

function T = hourly_table(S, Scn, hours)
% Hourly table for one design and scenario.
    T = table(hours(:), Scn.Multipliers(:), Scn.DemandMW(:), 1e3 * S.Ploss_MW(:), 1e3 * S.Qloss_MVAr(:), ...
        S.Vmin_pu(:), S.VminBus(:), S.Vmax_pu(:), S.VoltageDeviation(:), ...
        sum(S.Voltage_pu < 0.95 - 1e-9, 2), max(S.BranchS_MVA, [], 2), 100 * max(S.BranchLoading_pu, [], 2), ...
        'VariableNames', {'Hour', 'LoadMultiplier', 'Demand_MW', 'ActiveLoss_kW', 'ReactiveLoss_kVAr', ...
        'MinVoltage_pu', 'MinVoltageBus', 'MaxVoltage_pu', 'VoltageDeviation', 'UndervoltageBuses', ...
        'MaxBranchS_MVA', 'MaxBranchLoading_pct'});
end

function paper_axes(ax)
% Paper-style axes formatting (local to each axes; global defaults unchanged).
    set(ax, 'FontName', 'Times New Roman', 'FontSize', 10, 'Box', 'on', 'LineWidth', 0.8, ...
        'XGrid', 'on', 'YGrid', 'on', 'GridAlpha', 0.25);
end

function figs = make_figures(SR, Settings, nBus)
% Creates all paper-style figures from the stored results.
    figs = gobjects(0);
    cols = [0.35 0.35 0.35; 0.00 0.447 0.741; 0.85 0.325 0.098];
    names = {'Base case', 'One DG', 'Two DGs'};
    ids = {'Base', 'OneDG', 'TwoDG'};
    mk = {'-o', '-s', '-^'};
    scn = SR.Scenarios;
    hrs = SR.Profiles.Hours(:);
    vLim = Settings.VoltageLimits;
    figPos = [100 100 900 650];
    try
        % Fig 1: four Saudi demand profiles
        f = figure('Name', 'Saudi load profiles', 'Color', 'w', 'Position', figPos);
        figs(end + 1) = f;
        ymax = 1.1 * max(arrayfun(@(x) max(x.DemandMW), scn));
        for s = 1:4
            ax = subplot(2, 2, s);
            bar(hrs, scn(s).DemandMW, 0.8, 'FaceColor', [0.65 0.80 0.92]);
            hold on;
            plot(hrs, scn(s).DemandMW, 'k-', 'LineWidth', 1);
            xlim([0.5 24.5]); ylim([0 ymax]); title(scn(s).Name); paper_axes(ax);
            if s > 2, xlabel('Hour'); end
            if mod(s, 2) == 1, ylabel('Feeder demand (MW)'); end
        end
        sgtitle('Saudi 24-hour feeder demand profiles', 'FontName', 'Times New Roman');

        % Fig 2: load multipliers
        f = figure('Name', 'Load multipliers', 'Color', 'w', 'Position', [100 100 800 450]);
        figs(end + 1) = f;
        hold on;
        mkr = {'-o', '-s', '-^', '-d'};
        for s = 1:4
            plot(hrs, scn(s).Multipliers, mkr{s}, 'LineWidth', 1.5, 'MarkerSize', 4);
        end
        xlabel('Hour'); ylabel('Load multiplier (p.u. of nominal)'); xlim([1 24]);
        legend({scn.Name}, 'Location', 'best'); title('Hourly load multipliers'); paper_axes(gca);

        % Fig 3-4: hourly active and reactive losses
        for q = 1:2
            if q == 1
                fld = 'Ploss_MW'; yl = 'Active loss (kW)'; nm = 'Hourly active losses';
            else
                fld = 'Qloss_MVAr'; yl = 'Reactive loss (kVAr)'; nm = 'Hourly reactive losses';
            end
            f = figure('Name', nm, 'Color', 'w', 'Position', figPos);
            figs(end + 1) = f;
            for s = 1:4
                ax = subplot(2, 2, s);
                hold on;
                for d = 1:3
                    plot(hrs, 1e3 * SR.Designs.(ids{d}).Scenario(s).(fld), mk{d}, 'Color', cols(d, :), ...
                         'LineWidth', 1.4, 'MarkerSize', 4);
                end
                xlim([1 24]); title(scn(s).Name); paper_axes(ax);
                if s > 2, xlabel('Hour'); end
                if mod(s, 2) == 1, ylabel(yl); end
                if s == 1, legend(names, 'Location', 'best'); end
            end
            sgtitle(nm, 'FontName', 'Times New Roman');
        end

        % Fig 5: minimum voltage comparison
        f = figure('Name', 'Minimum voltage comparison', 'Color', 'w', 'Position', figPos);
        figs(end + 1) = f;
        for s = 1:4
            ax = subplot(2, 2, s);
            hold on;
            for d = 1:3
                plot(hrs, SR.Designs.(ids{d}).Scenario(s).Vmin_pu, mk{d}, 'Color', cols(d, :), ...
                     'LineWidth', 1.4, 'MarkerSize', 4);
            end
            yline(vLim(1), 'r--', '0.95 p.u.');
            xlim([1 24]); title(scn(s).Name); paper_axes(ax);
            if s > 2, xlabel('Hour'); end
            if mod(s, 2) == 1, ylabel('Minimum voltage (p.u.)'); end
            if s == 1, legend(names, 'Location', 'best'); end
        end
        sgtitle('Hourly minimum bus voltage', 'FontName', 'Times New Roman');

        % Fig 6: base vs one DG vs two DGs (daily metrics by scenario)
        f = figure('Name', 'Base vs one DG vs two DGs', 'Color', 'w', 'Position', [100 100 1100 420]);
        figs(end + 1) = f;
        C = SR.Tables.Comparison;
        metricNames = {'DailyLoss_MWh', 'DailyQLoss_MVArh', 'UnderVoltageBusHours'};
        metricLabel = {'Daily active loss (MWh)', 'Daily reactive loss (MVArh)', 'Undervoltage bus-hours'};
        for q = 1:3
            ax = subplot(1, 3, q);
            Y = [C.(metricNames{q})(1:4), C.(metricNames{q})(5:8), C.(metricNames{q})(9:12)];
            b = bar(Y, 'grouped');
            for d = 1:3, b(d).FaceColor = cols(d, :); end
            set(ax, 'XTick', 1:4, 'XTickLabel', {scn.Name}, 'XTickLabelRotation', 25);
            ylabel(metricLabel{q}); paper_axes(ax);
            if q == 1, legend(names, 'Location', 'best'); end
        end
        sgtitle('Base case versus one DG versus two DGs', 'FontName', 'Times New Roman');

        % Fig 7: voltage profile at the base-case critical hour of each scenario
        f = figure('Name', 'Voltage profile at critical hours', 'Color', 'w', 'Position', figPos);
        figs(end + 1) = f;
        for s = 1:4
            [~, hc] = min(SR.Designs.Base.Scenario(s).Vmin_pu);
            ax = subplot(2, 2, s);
            hold on;
            for d = 1:3
                plot(1:nBus, SR.Designs.(ids{d}).Scenario(s).Voltage_pu(hc, :), mk{d}, 'Color', cols(d, :), ...
                     'LineWidth', 1.3, 'MarkerSize', 4);
            end
            yline(vLim(1), 'r--'); yline(vLim(2), 'r--');
            xlim([1 nBus]); paper_axes(ax);
            title(sprintf('%s (critical hour %d)', scn(s).Name, hrs(hc)));
            if s > 2, xlabel('Bus number'); end
            if mod(s, 2) == 1, ylabel('Voltage (p.u.)'); end
            if s == 1, legend(names, 'Location', 'southwest'); end
        end
        sgtitle('Bus voltage profile at the base-case critical hour', 'FontName', 'Times New Roman');

        % Fig 8-11: four scenario-specific 3D voltage surfaces.
        % Each surface is the actual 24-hour x 33-bus voltage matrix; no
        % interpolation or artificial data are introduced.
        for s = 1:4
            f = figure('Name', ['3D voltage - ' scn(s).Name], 'Color', 'w', ...
                       'Position', [50 100 1450 500]);
            figs(end + 1) = f;
            for d = 1:3
                ax = subplot(1, 3, d);
                V = SR.Designs.(ids{d}).Scenario(s).Voltage_pu;
                [X, Y] = meshgrid(1:nBus, hrs);
                surf(ax, X, Y, V, 'EdgeColor', 'none');
                shading(ax, 'interp');
                xlabel(ax, 'Bus number'); ylabel(ax, 'Hour'); zlabel(ax, 'Voltage (p.u.)');
                title(ax, names{d});
                xlim(ax, [1 nBus]); ylim(ax, [1 24]); zlim(ax, [0.90 1.05]);
                caxis(ax, [0.90 1.05]);
                view(ax, 45, 30); colorbar(ax); paper_axes(ax);
            end
            sgtitle(['24-hour 3D voltage profile: ' scn(s).Name], ...
                    'FontName', 'Times New Roman');
        end

        % Fig 12: DG locations and capacities
        f = figure('Name', 'DG locations and capacities', 'Color', 'w', 'Position', [100 100 800 550]);
        figs(end + 1) = f;
        for d = 2:3
            ax = subplot(2, 1, d - 1);
            v = zeros(nBus, 1);
            v(SR.Designs.(ids{d}).DGBuses) = SR.Designs.(ids{d}).DGSizesMW;
            bar(1:nBus, v, 0.6, 'FaceColor', cols(d, :));
            hold on;
            for k = 1:numel(SR.Designs.(ids{d}).DGBuses)
                bb = SR.Designs.(ids{d}).DGBuses(k);
                pp = SR.Designs.(ids{d}).DGSizesMW(k);
                text(bb, pp, sprintf('Bus %d: %.2f MW', bb, pp), 'HorizontalAlignment', 'center', ...
                     'VerticalAlignment', 'bottom', 'FontName', 'Times New Roman');
            end
            xlim([0 nBus + 1]); ylim([0 1.25 * max(Settings.DGSizeLimitsMW(2) * 0.5, max(v))]);
            ylabel('DG capacity (MW)'); title(names{d}); paper_axes(ax);
            if d == 3, xlabel('Bus number'); end
        end
        sgtitle('Optimal DG locations and capacities (same design in all scenarios)', 'FontName', 'Times New Roman');

        % Fig 13: final scenario comparison
        f = figure('Name', 'Final scenario comparison', 'Color', 'w', 'Position', figPos);
        figs(end + 1) = f;
        pick = @(fld) [C.(fld)(1:4), C.(fld)(5:8), C.(fld)(9:12)];
        lossAll = pick('DailyLoss_MWh');
        lossRed = 100 * (lossAll(:, [1 1 1]) - lossAll) ./ lossAll(:, [1 1 1]);
        panels = {lossRed(:, 2:3), pick('MinVoltage_pu'), pick('UnderVoltageBusHours'), pick('MaxBranchS_MVA')};
        ylab = {'Active-loss reduction (%)', 'Lowest voltage (p.u.)', 'Undervoltage bus-hours', ...
                'Peak branch apparent power (MVA)'};
        for q = 1:4
            ax = subplot(2, 2, q);
            b = bar(panels{q}, 'grouped');
            if q == 1
                for d = 1:2, b(d).FaceColor = cols(d + 1, :); end
            else
                for d = 1:3, b(d).FaceColor = cols(d, :); end
            end
            set(ax, 'XTick', 1:4, 'XTickLabel', {scn.Name}, 'XTickLabelRotation', 20);
            ylabel(ylab{q}); paper_axes(ax);
            if q == 2, yline(vLim(1), 'r--'); ylim([0.85 1.02]); end
            if q == 1, legend(names(2:3), 'Location', 'best'); end
            if q == 2, legend(names, 'Location', 'southeast'); end
        end
        sgtitle('Final scenario comparison', 'FontName', 'Times New Roman');
        drawnow;
        if isfield(Settings, 'SaveFigures') && Settings.SaveFigures
            for k = 1:numel(figs)
                if isgraphics(figs(k))
                    figure(figs(k));
                    drawnow;
                    safeName = regexprep(get(figs(k), 'Name'), '[^A-Za-z0-9]+', '_');
                    saveas(figs(k), fullfile(Settings.FigureFolder, [safeName '.png']));
                    saveas(figs(k), fullfile(Settings.FigureFolder, [safeName '.pdf']));
                end
            end
        end
    catch ME
        warning('Saudi:FigureError', 'Figure creation stopped: %s', ME.message);
    end
end
