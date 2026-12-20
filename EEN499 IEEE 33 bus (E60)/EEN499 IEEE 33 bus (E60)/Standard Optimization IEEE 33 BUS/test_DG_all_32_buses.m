clc;
clear;
close all;

define_constants;

%% ============================================================
% IEEE 33-BUS
% SINGLE 1-MW DG - ALL 32 POSSIBLE LOCATIONS
%
% Main objective:
%       Minimize Active Power Loss
%
% Constraints:
%       0.95 <= V <= 1.05 p.u.
%
% Secondary indicators:
%       Reactive Loss
%       Voltage Deviation
%       Minimum Voltage
%       Number of Under-Voltage Buses
% =============================================================

%% ============================================================
% 1. LOAD STANDARD IEEE 33-BUS CASE
% ============================================================

mpc_base = case33_standard();

mpopt = mpoption( ...
    'verbose', 0, ...
    'out.all', 0);

%% ============================================================
% 2. DG SETTINGS
% ============================================================

Pdg_MW = 1.0;       % Fixed DG size
PF_DG  = 1.0;       % Unity power factor

% Test ALL buses except slack bus 1
DG_buses = 2:33;

% Voltage limits
Vmin_limit = 0.95;
Vmax_limit = 1.05;

%% ============================================================
% 3. RUN BASE CASE
% ============================================================

baseResult = runpf(mpc_base, mpopt);

if ~baseResult.success
    error('Base-case power flow did not converge.');
end

%% Active branches
active_base = find( ...
    baseResult.branch(:, BR_STATUS) == 1);

%% Bus data
BusNumbers = baseResult.bus(:, BUS_I);

number_of_buses = size(baseResult.bus, 1);

Vbase = baseResult.bus(:, VM);

%% ============================================================
% 4. BASE CASE LOSSES
% ============================================================

Pbranch_base = ...
    baseResult.branch(active_base, PF) + ...
    baseResult.branch(active_base, PT);

Qbranch_base = ...
    baseResult.branch(active_base, QF) + ...
    baseResult.branch(active_base, QT);

P_loss_base = sum(Pbranch_base);

Q_loss_base = sum(Qbranch_base);

%% ============================================================
% 5. BASE CASE VOLTAGE RESULTS
% ============================================================

[Vmin_base, minRowBase] = min(Vbase);
[Vmax_base, maxRowBase] = max(Vbase);

Vmin_bus_base = ...
    baseResult.bus(minRowBase, BUS_I);

Vmax_bus_base = ...
    baseResult.bus(maxRowBase, BUS_I);

% Same voltage deviation definition used in your previous code
VoltageDeviation_base = ...
    sum(abs(1 - Vbase));

UnderVoltage_base = ...
    sum(Vbase < Vmin_limit);

OverVoltage_base = ...
    sum(Vbase > Vmax_limit);

%% ============================================================
% 6. PRINT BASE CASE
% ============================================================

fprintf('\n');
fprintf('====================================================\n');
fprintf('              IEEE 33-BUS BASE CASE\n');
fprintf('====================================================\n');

fprintf('Active Power Loss       = %.6f MW\n', ...
    P_loss_base);

fprintf('Reactive Power Loss     = %.6f MVAr\n', ...
    Q_loss_base);

fprintf('Minimum Voltage         = %.6f p.u. at Bus %d\n', ...
    Vmin_base, Vmin_bus_base);

fprintf('Maximum Voltage         = %.6f p.u. at Bus %d\n', ...
    Vmax_base, Vmax_bus_base);

fprintf('Voltage Deviation       = %.6f\n', ...
    VoltageDeviation_base);

fprintf('Under-Voltage Buses     = %d\n', ...
    UnderVoltage_base);

fprintf('Over-Voltage Buses      = %d\n', ...
    OverVoltage_base);

fprintf('====================================================\n');

%% ============================================================
% 7. PREPARE RESULT ARRAYS
% ============================================================

n = length(DG_buses);

P_Loss = NaN(n,1);
Q_Loss = NaN(n,1);

LossReduction = NaN(n,1);

V_Min = NaN(n,1);
V_Max = NaN(n,1);

V_Min_Bus = NaN(n,1);
V_Max_Bus = NaN(n,1);

VoltageDeviation = NaN(n,1);

UnderVoltage = NaN(n,1);
OverVoltage = NaN(n,1);

VoltageSatisfied = false(n,1);
Converged = false(n,1);

MaxBranchLoading_percent = NaN(n,1);

VoltageProfiles = ...
    NaN(number_of_buses,n);

%% ============================================================
% 8. TEST DG AT EVERY BUS FROM 2 TO 33
% ============================================================

for k = 1:n

    % Always start from untouched base case
    mpc = mpc_base;

    dgBus = DG_buses(k);

    fprintf('Testing DG at Bus %d ...\n', dgBus);

    %% Find bus row
    busRow = find( ...
        mpc.bus(:,BUS_I) == dgBus);

    if isempty(busRow)
        warning('Bus %d not found.', dgBus);
        continue;
    end

    %% ========================================================
    % DG MODEL
    %
    % DG is represented as negative load.
    %
    % Pdg = 1 MW
    % PF  = 1.0
    % Qdg = 0 MVAr
    % =========================================================

    Qdg_MVAr = ...
        Pdg_MW * tan(acos(PF_DG));

    mpc.bus(busRow,PD) = ...
        mpc.bus(busRow,PD) - Pdg_MW;

    mpc.bus(busRow,QD) = ...
        mpc.bus(busRow,QD) - Qdg_MVAr;

    %% ========================================================
    % RUN POWER FLOW
    % =========================================================

    result = runpf(mpc,mpopt);

    if ~result.success

        warning( ...
            'Power flow failed for DG at Bus %d.', ...
            dgBus);

        continue;
    end

    Converged(k) = true;

    %% ========================================================
    % VOLTAGE RESULTS
    % =========================================================

    V = result.bus(:,VM);

    VoltageProfiles(:,k) = V;

    [V_Min(k),minRow] = min(V);
    [V_Max(k),maxRow] = max(V);

    V_Min_Bus(k) = ...
        result.bus(minRow,BUS_I);

    V_Max_Bus(k) = ...
        result.bus(maxRow,BUS_I);

    VoltageDeviation(k) = ...
        sum(abs(1 - V));

    UnderVoltage(k) = ...
        sum(V < Vmin_limit);

    OverVoltage(k) = ...
        sum(V > Vmax_limit);

    VoltageSatisfied(k) = ...
        V_Min(k) >= Vmin_limit && ...
        V_Max(k) <= Vmax_limit;

    %% ========================================================
    % POWER LOSSES
    % =========================================================

    activeRows = find( ...
        result.branch(:,BR_STATUS) == 1);

    Pbranch = ...
        result.branch(activeRows,PF) + ...
        result.branch(activeRows,PT);

    Qbranch = ...
        result.branch(activeRows,QF) + ...
        result.branch(activeRows,QT);

    P_Loss(k) = sum(Pbranch);

    Q_Loss(k) = sum(Qbranch);

    %% ========================================================
    % ACTIVE LOSS REDUCTION
    % =========================================================

    LossReduction(k) = ...
        ((P_loss_base - P_Loss(k)) / ...
        P_loss_base) * 100;

    %% ========================================================
    % OPTIONAL BRANCH LOADING
    %
    % Only evaluated if MATPOWER case contains RATE_A values.
    % case33bw often does not contain useful branch ratings.
    % =========================================================

    rateA = ...
        result.branch(activeRows,RATE_A);

    validRatings = rateA > 0;

    if any(validRatings)

        PF_from = result.branch(activeRows,PF);
        QF_from = result.branch(activeRows,QF);

        PT_to = result.branch(activeRows,PT);
        QT_to = result.branch(activeRows,QT);

        S_from = ...
            sqrt(PF_from.^2 + QF_from.^2);

        S_to = ...
            sqrt(PT_to.^2 + QT_to.^2);

        Smax = max(S_from,S_to);

        loading = ...
            100 * Smax(validRatings) ./ ...
            rateA(validRatings);

        MaxBranchLoading_percent(k) = ...
            max(loading);

    end

end

%% ============================================================
% 9. CREATE RESULTS TABLE
% ============================================================

Results = table( ...
    DG_buses', ...
    Converged, ...
    P_Loss, ...
    Q_Loss, ...
    LossReduction, ...
    V_Min, ...
    V_Min_Bus, ...
    V_Max, ...
    V_Max_Bus, ...
    VoltageDeviation, ...
    UnderVoltage, ...
    OverVoltage, ...
    VoltageSatisfied, ...
    MaxBranchLoading_percent, ...
    'VariableNames',{ ...
    'DG_Bus', ...
    'Converged', ...
    'ActiveLoss_MW', ...
    'ReactiveLoss_MVAr', ...
    'LossReduction_percent', ...
    'MinimumVoltage_pu', ...
    'MinimumVoltageBus', ...
    'MaximumVoltage_pu', ...
    'MaximumVoltageBus', ...
    'VoltageDeviation', ...
    'UnderVoltageBuses', ...
    'OverVoltageBuses', ...
    'VoltageLimitSatisfied', ...
    'MaxBranchLoading_percent'});

%% Remove failed cases from ranking
ValidResults = ...
    Results(Results.Converged == true,:);

%% ============================================================
% 10. RANK ALL LOCATIONS
%
% PRIMARY:
%     Minimum Active Power Loss
%
% SECONDARY:
%     Fewer under-voltage buses
%     Lower voltage deviation
%     Higher minimum voltage
% ============================================================

Ranking_All = sortrows( ...
    ValidResults, ...
    { ...
    'ActiveLoss_MW', ...
    'UnderVoltageBuses', ...
    'VoltageDeviation', ...
    'MinimumVoltage_pu' ...
    }, ...
    { ...
    'ascend', ...
    'ascend', ...
    'ascend', ...
    'descend' ...
    });

%% ============================================================
% 11. SELECT FINAL BEST DG LOCATION
% ============================================================

FeasibleResults = ...
    ValidResults( ...
    ValidResults.VoltageLimitSatisfied == true,:);

if ~isempty(FeasibleResults)

    % Among locations satisfying voltage limits,
    % select lowest active power loss.

    Ranking_Feasible = sortrows( ...
        FeasibleResults, ...
        { ...
        'ActiveLoss_MW', ...
        'VoltageDeviation', ...
        'MinimumVoltage_pu' ...
        }, ...
        { ...
        'ascend', ...
        'ascend', ...
        'descend' ...
        });

    BestResult = Ranking_Feasible(1,:);

    SelectionStatus = ...
        "VOLTAGE LIMIT SATISFIED";

else

    % No 1-MW location can fully fix the voltage problem.
    %
    % We still select the location producing the
    % minimum active power loss.
    %
    % DG sizing will be optimized afterward.

    BestResult = Ranking_All(1,:);

    SelectionStatus = ...
        "BEST LOSS LOCATION - DG SIZE MUST BE OPTIMIZED";

end

BestDG_Bus = ...
    BestResult.DG_Bus;

%% Locate best profile
bestK = find( ...
    DG_buses == BestDG_Bus, ...
    1);

BestVoltageProfile = ...
    VoltageProfiles(:,bestK);

%% ============================================================
% 12. PRINT FULL RESULTS
% ============================================================

disp(' ');
disp('==============================================================');
disp('               ALL 32 DG LOCATION RESULTS');
disp('==============================================================');

disp(Results);

%% ============================================================
% 13. PRINT RANKING
% ============================================================

disp(' ');
disp('==============================================================');
disp('        DG LOCATION RANKING - ACTIVE LOSS PRIMARY');
disp('==============================================================');

disp(Ranking_All);

%% ============================================================
% 14. PRINT FINAL BEST LOCATION
% ============================================================

fprintf('\n');
fprintf('====================================================\n');
fprintf('             BEST 1-MW DG LOCATION\n');
fprintf('====================================================\n');

fprintf('DG Size                 = %.2f MW\n', ...
    Pdg_MW);

fprintf('DG Power Factor         = %.2f\n', ...
    PF_DG);

fprintf('Selected DG Bus         = %d\n', ...
    BestDG_Bus);

fprintf('Selection Status        = %s\n', ...
    SelectionStatus);

fprintf('\n');

fprintf('Active Power Loss       = %.6f MW\n', ...
    BestResult.ActiveLoss_MW);

fprintf('Base Active Loss        = %.6f MW\n', ...
    P_loss_base);

fprintf('Loss Reduction          = %.2f %%\n', ...
    BestResult.LossReduction_percent);

fprintf('\n');

fprintf('Reactive Power Loss     = %.6f MVAr\n', ...
    BestResult.ReactiveLoss_MVAr);

fprintf('Minimum Voltage         = %.6f p.u.\n', ...
    BestResult.MinimumVoltage_pu);

fprintf('Minimum Voltage Bus     = %d\n', ...
    BestResult.MinimumVoltageBus);

fprintf('Maximum Voltage         = %.6f p.u.\n', ...
    BestResult.MaximumVoltage_pu);

fprintf('Voltage Deviation       = %.6f\n', ...
    BestResult.VoltageDeviation);

fprintf('Under-Voltage Buses     = %d\n', ...
    BestResult.UnderVoltageBuses);

fprintf('Over-Voltage Buses      = %d\n', ...
    BestResult.OverVoltageBuses);

fprintf('Voltage Limit Satisfied = %d\n', ...
    BestResult.VoltageLimitSatisfied);

if ~isnan(BestResult.MaxBranchLoading_percent)

    fprintf('Max Branch Loading      = %.2f %%\n', ...
        BestResult.MaxBranchLoading_percent);

else

    fprintf('Max Branch Loading      = N/A (RATE_A not defined)\n');

end

fprintf('====================================================\n');

%% ============================================================
% 15. BASE CASE VS BEST DG
% ============================================================

fprintf('\n');
fprintf('====================================================\n');
fprintf('             BASE CASE VS BEST DG\n');
fprintf('====================================================\n');

fprintf('Active Loss\n');
fprintf('Base Case : %.6f MW\n', ...
    P_loss_base);

fprintf('Best DG   : %.6f MW\n', ...
    BestResult.ActiveLoss_MW);

fprintf('\n');

fprintf('Minimum Voltage\n');
fprintf('Base Case : %.6f p.u.\n', ...
    Vmin_base);

fprintf('Best DG   : %.6f p.u.\n', ...
    BestResult.MinimumVoltage_pu);

fprintf('\n');

fprintf('Voltage Deviation\n');
fprintf('Base Case : %.6f\n', ...
    VoltageDeviation_base);

fprintf('Best DG   : %.6f\n', ...
    BestResult.VoltageDeviation);

fprintf('\n');

fprintf('Under-Voltage Buses\n');
fprintf('Base Case : %d\n', ...
    UnderVoltage_base);

fprintf('Best DG   : %d\n', ...
    BestResult.UnderVoltageBuses);

fprintf('====================================================\n');

%% ============================================================
% 17. FIGURE 1
% BASE CASE VS BEST DG VOLTAGE PROFILE
% ============================================================

figure(1);

plot( ...
    BusNumbers, ...
    Vbase, ...
    'k--', ...
    'LineWidth',2);

hold on;

plot( ...
    BusNumbers, ...
    BestVoltageProfile, ...
    'b-', ...
    'LineWidth',2);

yline( ...
    Vmin_limit, ...
    'r--', ...
    '0.95 p.u. Limit', ...
    'LineWidth',1.5);

yline( ...
    Vmax_limit, ...
    'r--', ...
    '1.05 p.u. Limit', ...
    'LineWidth',1.5);

xlabel('Bus Number');
ylabel('Voltage Magnitude (p.u.)');

title( ...
    sprintf( ...
    'Voltage Profile: Base Case vs 1-MW DG at Bus %d', ...
    BestDG_Bus));

legend( ...
    'Base Case', ...
    sprintf('1-MW DG at Bus %d',BestDG_Bus), ...
    '0.95 p.u. Limit', ...
    '1.05 p.u. Limit', ...
    'Location','best');

xlim([1 33]);

grid on;

%% ============================================================
% 18. FIGURE 2
% ACTIVE POWER LOSS FOR ALL DG LOCATIONS
% ============================================================

figure(2);

bar( ...
    DG_buses, ...
    P_Loss);

hold on;

yline( ...
    P_loss_base, ...
    'r--', ...
    sprintf( ...
    'Base Case = %.4f MW', ...
    P_loss_base), ...
    'LineWidth',1.5);

plot( ...
    BestDG_Bus, ...
    BestResult.ActiveLoss_MW, ...
    'kp', ...
    'MarkerSize',14, ...
    'MarkerFaceColor','y');

xlabel('DG Location (Bus)');
ylabel('Active Power Loss (MW)');

title('Active Power Loss for 1-MW DG at Every Bus');

xticks(2:33);

xlim([1 34]);

grid on;

%% ============================================================
% 19. FIGURE 3
% LOSS REDUCTION
% ============================================================

figure(3);

bar( ...
    DG_buses, ...
    LossReduction);

xlabel('DG Location (Bus)');
ylabel('Active Power Loss Reduction (%)');

title('Loss Reduction for 1-MW DG at Every Bus');

xticks(2:33);

xlim([1 34]);

grid on;

%% ============================================================
% 20. FIGURE 4
% MINIMUM VOLTAGE
% ============================================================

figure(4);

bar( ...
    DG_buses, ...
    V_Min);

hold on;

yline( ...
    Vmin_limit, ...
    'r--', ...
    '0.95 p.u. Limit', ...
    'LineWidth',1.5);

yline( ...
    Vmin_base, ...
    'k--', ...
    sprintf( ...
    'Base Case = %.4f p.u.', ...
    Vmin_base), ...
    'LineWidth',1.5);

xlabel('DG Location (Bus)');
ylabel('Minimum System Voltage (p.u.)');

title('Minimum Voltage for Each DG Location');

xticks(2:33);

xlim([1 34]);

grid on;

%% ============================================================
% 21. FIGURE 5
% UNDER-VOLTAGE BUSES
% ============================================================

figure(5);

bar( ...
    DG_buses, ...
    UnderVoltage);

hold on;

yline( ...
    UnderVoltage_base, ...
    'r--', ...
    sprintf( ...
    'Base Case = %d Buses', ...
    UnderVoltage_base), ...
    'LineWidth',1.5);

xlabel('DG Location (Bus)');
ylabel('Number of Buses Below 0.95 p.u.');

title('Under-Voltage Buses for Each DG Location');

xticks(2:33);

xlim([1 34]);

grid on;