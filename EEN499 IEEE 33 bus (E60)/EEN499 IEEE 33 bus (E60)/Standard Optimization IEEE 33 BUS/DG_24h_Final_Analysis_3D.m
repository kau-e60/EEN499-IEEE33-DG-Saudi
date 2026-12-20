clear;
clc;
close all;

define_constants;

%% ============================================================
% IEEE 33-BUS - FINAL 24-HOUR DG LOCATION & SIZE ANALYSIS
%
% Network: case33mg.m
% Load profile: Sustainability 2020, 12, 6154, Table A1
%
% HARD CONSTRAINT:
%   0.95 <= V <= 1.05 p.u. at every bus and every hour.
%
% Any Bus + DG Size that violates the voltage constraint is
% rejected and does NOT enter the ranking.
%
% Evaluation rules:
%   HARD GATE: 0.95 <= V <= 1.05 p.u. at every bus/hour.
%   Any case outside this range is rejected immediately.
%
% Ranking among feasible cases:
%   1) Minimum 24-h active-loss energy [MWh]
%   2) Minimum time-weighted voltage deviation [p.u.-h]
%   3) Higher worst minimum voltage
%   4) Minimum under-voltage bus-hours (must be zero if feasible)
%   5) Minimum 24-h reactive-loss energy [MVArh]
%   6) No branch overload if RATE_A ratings are available
%
% DG: single fixed-P DG, unity power factor.
% Time step: 1 hour, total horizon = 24 h.
%% ============================================================

%% 1) LOAD CASE
mpc0 = case33mg();
mpopt = mpoption('verbose',0,'out.all',0);

nBuses = size(mpc0.bus,1);
BusNumbers = mpc0.bus(:,BUS_I);

%% 2) ORIGINAL LOADS FROM case33mg
Pbase = mpc0.bus(:,PD);      % MW
Qbase = mpc0.bus(:,QD);      % MVAr

Pbase_total_MW = sum(Pbase);
Qbase_total_MVAr = sum(Qbase);

fprintf('\n============================================================\n');
fprintf('ORIGINAL case33mg DATA\n');
fprintf('============================================================\n');
fprintf('Total Active Load   = %.4f MW\n',Pbase_total_MW);
fprintf('Total Reactive Load = %.4f MVAr\n',Qbase_total_MVAr);
fprintf('============================================================\n');

%% 3) PUBLISHED 24-HOUR ACTIVE LOAD PROFILE
Hour = (0:23)';

P24_kW = [ ...
    2950; 2800; 2650; 2500; 2450; 2400; ...
    2450; 2550; 2650; 3000; 3300; 3450; ...
    3500; 3350; 3250; 3150; 3150; 3300; ...
    3700; 3715; 3650; 3600; 3400; 3200 ];

SourcePeak_kW = max(P24_kW);
CasePeak_kW = Pbase_total_MW * 1000;

if abs(SourcePeak_kW - CasePeak_kW) > 1
    warning('Published profile peak does not match case33mg peak load.');
end

LoadMultiplier = P24_kW / SourcePeak_kW;

dt_h = ones(24,1);  % each point represents one hour

Ptotal_hourly_MW = Pbase_total_MW .* LoadMultiplier;
Qtotal_hourly_MVAr = Qbase_total_MVAr .* LoadMultiplier;

LoadProfileTable = table( ...
    Hour,P24_kW,LoadMultiplier,dt_h, ...
    Ptotal_hourly_MW,Qtotal_hourly_MVAr, ...
    'VariableNames',{ ...
    'Hour','PublishedActiveLoad_kW','LoadMultiplier','TimeStep_h', ...
    'SystemActiveLoad_MW','SystemReactiveLoad_MVAr'});

%% 4) HARD VOLTAGE CONSTRAINT
VLOW = 0.95;
VHIGH = 1.05;
VTOL = 1e-6;  % solver numerical tolerance only

%% 5) DG SEARCH SETTINGS
DG_Buses = (2:33)';
DG_PF = 1.00;
DG_Max_MW = Pbase_total_MW;

% Accurate coarse-to-fine search
DG_CoarseStep_MW = 0.05;
DG_FineStep_MW = 0.01;
DG_FineWindow_MW = 0.05;

DG_CoarseSizes = (DG_CoarseStep_MW:DG_CoarseStep_MW:DG_Max_MW)';
if abs(DG_CoarseSizes(end)-DG_Max_MW) > 1e-9
    DG_CoarseSizes = [DG_CoarseSizes; DG_Max_MW];
end
DG_CoarseSizes = unique(DG_CoarseSizes);

%% 6) BRANCH RATING CHECK
active0 = find(mpc0.branch(:,BR_STATUS)==1);
RateA0 = mpc0.branch(active0,RATE_A);
HasBranchRatings = any(RateA0 > 0);

if ~HasBranchRatings
    fprintf('\nWARNING:\n');
    fprintf('case33mg RATE_A values are zero.\n');
    fprintf('Thermal overload percentage cannot be verified.\n');
    fprintf('Maximum branch apparent power (MVA) will be reported.\n');
end

%% 7) CRITICAL HOURS FIRST FOR FASTER REJECTION
% Peak hour is checked first for undervoltage.
% Minimum-load hour is checked second for overvoltage.
% If both pass, all remaining hours are still checked.
[~,PeakIdx] = max(P24_kW);
[~,MinLoadIdx] = min(P24_kW);
CriticalOrder = unique([PeakIdx,MinLoadIdx,1:24],'stable');

%% 8) BASE CASE - FULL 24 HOURS
fprintf('\nRunning 24-hour BASE CASE...\n');

Base = evaluate_case_24h( ...
    mpc0,0,0,0,Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
    VLOW,VHIGH,VTOL,mpopt,1:24,false);

fprintf('\n============================================================\n');
fprintf('24-HOUR BASE CASE\n');
fprintf('============================================================\n');
fprintf('Daily Active Loss Energy   = %.6f MWh\n',Base.DailyActiveLoss_MWh);
fprintf('Daily Reactive Loss Energy = %.6f MVArh\n',Base.DailyReactiveLoss_MVArh);
fprintf('Worst Minimum Voltage      = %.6f p.u. at %02d:00\n', ...
    Base.WorstMinimumVoltage_pu,Base.HourWorstVoltage);
fprintf('Best Minimum Voltage       = %.6f p.u. at %02d:00\n', ...
    Base.BestMinimumVoltage_pu,Base.HourBestVoltage);
fprintf('Voltage Deviation          = %.6f p.u.-h\n',Base.VoltageDeviation_pu_h);
fprintf('Under-Voltage Bus-Hours    = %.0f\n',Base.UnderVoltageBusHours);
fprintf('============================================================\n');

Base24hTable = table( ...
    Hour,P24_kW,LoadMultiplier,dt_h, ...
    Base.Ploss_hourly,Base.Qloss_hourly, ...
    Base.Vmin_hourly,Base.VminBus_hourly,Base.Vmax_hourly, ...
    Base.VoltageDeviation_hourly, ...
    Base.UnderVoltageBuses_hourly,Base.OverVoltageBuses_hourly, ...
    'VariableNames',{ ...
    'Hour','SystemLoad_kW','LoadMultiplier','TimeStep_h', ...
    'BaseActiveLoss_MW','BaseReactiveLoss_MVAr', ...
    'BaseMinimumVoltage_pu','BaseMinimumVoltageBus','BaseMaximumVoltage_pu', ...
    'BaseVoltageDeviation','BaseUnderVoltageBuses','BaseOverVoltageBuses'});

%% 9) COARSE SEARCH - STORE FEASIBLE CASES ONLY
fprintf('\n============================================================\n');
fprintf('COARSE SEARCH\n');
fprintf('============================================================\n');
fprintf('Candidate buses    = %d\n',length(DG_Buses));
fprintf('DG step            = %.3f MW\n',DG_CoarseStep_MW);
fprintf('Maximum DG size    = %.3f MW\n',DG_Max_MW);
fprintf('Hard voltage range = %.2f to %.2f p.u.\n',VLOW,VHIGH);
fprintf('============================================================\n');

maxCoarseCases = length(DG_Buses)*length(DG_CoarseSizes);
CoarseData = NaN(maxCoarseCases,18);
coarseCount = 0;

FeasibleCountPerBus = zeros(length(DG_Buses),1);
RejectedCountPerBus = zeros(length(DG_Buses),1);

for b = 1:length(DG_Buses)
    dgBus = DG_Buses(b);
    fprintf('Testing Bus %d ... ',dgBus);

    for s = 1:length(DG_CoarseSizes)
        Pdg = DG_CoarseSizes(s);
        Qdg = dg_q_from_pf(Pdg,DG_PF);

        R = evaluate_case_24h( ...
            mpc0,dgBus,Pdg,Qdg,Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
            VLOW,VHIGH,VTOL,mpopt,CriticalOrder,true);

        BranchFeasible = true;
        if R.Converged && R.VoltageFeasible24h && HasBranchRatings
            BranchFeasible = ...
                ~isnan(R.MaxBranchLoading_percent) && ...
                R.MaxBranchLoading_percent <= 100 + 1e-6;
        end

        if R.Converged && R.VoltageFeasible24h && BranchFeasible
            coarseCount = coarseCount + 1;
            CoarseData(coarseCount,:) = result_vector( ...
                dgBus,Pdg,R,Base.DailyActiveLoss_MWh);
            FeasibleCountPerBus(b) = FeasibleCountPerBus(b) + 1;
        else
            RejectedCountPerBus(b) = RejectedCountPerBus(b) + 1;
        end
    end

    fprintf('%d feasible sizes\n',FeasibleCountPerBus(b));
end

CoarseData = CoarseData(1:coarseCount,:);
CoarseFeasible = make_result_table(CoarseData);

if isempty(CoarseFeasible)
    error(['No feasible DG solution was found in the coarse search. ' ...
           'Increase DG_Max_MW or review the model.']);
end

%% 10) BEST COARSE FEASIBLE SIZE FOR EACH BUS
CoarseBestPerBus = empty_result_table();

for b = 1:length(DG_Buses)
    dgBus = DG_Buses(b);
    temp = CoarseFeasible(CoarseFeasible.DG_Bus==dgBus,:);

    if isempty(temp)
        continue;
    end

    temp = rank_feasible_table(temp);
    CoarseBestPerBus = [CoarseBestPerBus; temp(1,:)]; %#ok<AGROW>
end

%% 11) FINE SEARCH AROUND EACH BUS'S BEST FEASIBLE COARSE SIZE
fprintf('\n============================================================\n');
fprintf('FINE SEARCH\n');
fprintf('============================================================\n');
fprintf('Fine step   = %.3f MW\n',DG_FineStep_MW);
fprintf('Fine window = +/- %.3f MW\n',DG_FineWindow_MW);
fprintf('============================================================\n');

maxFineCases = height(CoarseBestPerBus)*20;
FineData = NaN(maxFineCases,18);
fineCount = 0;

for b = 1:height(CoarseBestPerBus)
    dgBus = CoarseBestPerBus.DG_Bus(b);
    coarseSize = CoarseBestPerBus.DG_Size_MW(b);

    FineMin = max(DG_FineStep_MW,coarseSize-DG_FineWindow_MW);
    FineMax = min(DG_Max_MW,coarseSize+DG_FineWindow_MW);
    FineSizes = unique([(FineMin:DG_FineStep_MW:FineMax)'; coarseSize]);

    fprintf('Refining Bus %d around %.3f MW ...\n',dgBus,coarseSize);

    for s = 1:length(FineSizes)
        Pdg = FineSizes(s);
        Qdg = dg_q_from_pf(Pdg,DG_PF);

        R = evaluate_case_24h( ...
            mpc0,dgBus,Pdg,Qdg,Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
            VLOW,VHIGH,VTOL,mpopt,CriticalOrder,true);

        BranchFeasible = true;
        if R.Converged && R.VoltageFeasible24h && HasBranchRatings
            BranchFeasible = ...
                ~isnan(R.MaxBranchLoading_percent) && ...
                R.MaxBranchLoading_percent <= 100 + 1e-6;
        end

        if R.Converged && R.VoltageFeasible24h && BranchFeasible
            fineCount = fineCount + 1;
            FineData(fineCount,:) = result_vector( ...
                dgBus,Pdg,R,Base.DailyActiveLoss_MWh);
        end
    end
end

FineData = FineData(1:fineCount,:);
FineFeasible = make_result_table(FineData);

%% 12) FINAL BEST FEASIBLE SIZE FOR EACH BUS
AllFeasible = [CoarseFeasible; FineFeasible];
BestPerBus = empty_result_table();

for b = 1:length(DG_Buses)
    dgBus = DG_Buses(b);
    temp = AllFeasible(AllFeasible.DG_Bus==dgBus,:);

    if isempty(temp)
        continue;
    end

    [~,ia] = unique(temp.DG_Size_MW,'stable');
    temp = temp(ia,:);
    temp = rank_feasible_table(temp);
    BestPerBus = [BestPerBus; temp(1,:)]; %#ok<AGROW>
end

if isempty(BestPerBus)
    error('No voltage-feasible bus was found for the tested DG-size range.');
end

%% 13) FINAL GLOBAL RANKING - FEASIBLE ONLY
Ranking = rank_feasible_table(BestPerBus);
GlobalBest = Ranking(1,:);

BestBus = GlobalBest.DG_Bus;
BestDG_MW = GlobalBest.DG_Size_MW;
BestDG_MVAr = dg_q_from_pf(BestDG_MW,DG_PF);

SearchSummary = table( ...
    DG_Buses,FeasibleCountPerBus,RejectedCountPerBus, ...
    'VariableNames',{ ...
    'DG_Bus','FeasibleCoarseSizes','RejectedCoarseSizes'});

fprintf('\n============================================================\n');
fprintf('BEST FEASIBLE DG SIZE FOR EACH BUS\n');
fprintf('============================================================\n');
disp(Ranking(:,{ ...
    'DG_Bus','DG_Size_MW','DailyActiveLoss_MWh','LossReduction_percent', ...
    'VoltageDeviation_pu_h','WorstMinimumVoltage_pu','HourWorstVoltage', ...
    'DailyReactiveLoss_MVArh','MaxBranchApparentPower_MVA', ...
    'MaxBranchLoading_percent'}));

fprintf('\n============================================================\n');
fprintf('FINAL OPTIMAL FEASIBLE DG LOCATION AND SIZE\n');
fprintf('============================================================\n');
fprintf('Voltage constraint            = %.2f - %.2f p.u.\n',VLOW,VHIGH);
fprintf('BEST DG BUS                   = %d\n',BestBus);
fprintf('OPTIMAL DG SIZE               = %.3f MW\n',BestDG_MW);
fprintf('Base Daily Active Loss        = %.6f MWh\n',Base.DailyActiveLoss_MWh);
fprintf('Optimized Daily Active Loss   = %.6f MWh\n',GlobalBest.DailyActiveLoss_MWh);
fprintf('Daily Loss Reduction          = %.2f %%\n',GlobalBest.LossReduction_percent);
fprintf('Voltage Deviation             = %.6f p.u.-h\n',GlobalBest.VoltageDeviation_pu_h);
fprintf('Worst Minimum Voltage         = %.6f p.u. at %02d:00\n', ...
    GlobalBest.WorstMinimumVoltage_pu,GlobalBest.HourWorstVoltage);
fprintf('Best Minimum Voltage          = %.6f p.u. at %02d:00\n', ...
    GlobalBest.BestMinimumVoltage_pu,GlobalBest.HourBestVoltage);
fprintf('Under-Voltage Bus-Hours       = %.0f\n',GlobalBest.UnderVoltageBusHours);
fprintf('Over-Voltage Bus-Hours        = %.0f\n',GlobalBest.OverVoltageBusHours);
fprintf('Daily Reactive Loss           = %.6f MVArh\n',GlobalBest.DailyReactiveLoss_MVArh);

if HasBranchRatings
    fprintf('Maximum Branch Loading        = %.2f %%\n',GlobalBest.MaxBranchLoading_percent);
else
    fprintf('Maximum Branch Loading        = N/A (RATE_A = 0)\n');
    fprintf('Maximum Branch Apparent Power = %.6f MVA\n', ...
        GlobalBest.MaxBranchApparentPower_MVA);
end
fprintf('============================================================\n');

%% 14) FULL FINAL OPTIMAL CASE - NATURAL HOUR ORDER
Best24 = evaluate_case_24h( ...
    mpc0,BestBus,BestDG_MW,BestDG_MVAr,Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
    VLOW,VHIGH,VTOL,mpopt,1:24,false);

Final24hTable = table( ...
    Hour,P24_kW,LoadMultiplier,dt_h, ...
    Base.Ploss_hourly,Best24.Ploss_hourly, ...
    Base.Qloss_hourly,Best24.Qloss_hourly, ...
    Base.Vmin_hourly,Best24.Vmin_hourly, ...
    Base.VminBus_hourly,Best24.VminBus_hourly, ...
    Base.Vmax_hourly,Best24.Vmax_hourly, ...
    Best24.VoltageDeviation_hourly, ...
    'VariableNames',{ ...
    'Hour','SystemLoad_kW','LoadMultiplier','TimeStep_h', ...
    'BaseActiveLoss_MW','OptimizedActiveLoss_MW', ...
    'BaseReactiveLoss_MVAr','OptimizedReactiveLoss_MVAr', ...
    'BaseMinimumVoltage_pu','OptimizedMinimumVoltage_pu', ...
    'BaseMinimumVoltageBus','OptimizedMinimumVoltageBus', ...
    'BaseMaximumVoltage_pu','OptimizedMaximumVoltage_pu', ...
    'OptimizedVoltageDeviation'});

%% 15) FIGURE 1 - LOAD PROFILE
figure('Name','24-Hour Load Profile','NumberTitle','off');
plot(Hour,P24_kW,'-o','LineWidth',1.5);
grid on;
xlabel('Hour');
ylabel('Total Active Load (kW)');
title('Published IEEE 33-Bus 24-Hour Load Profile');
xticks(0:23);

%% 16) FIGURE 2 - HOURLY ACTIVE LOSS
figure('Name','Hourly Active Loss','NumberTitle','off');
plot(Hour,Base.Ploss_hourly,'--o','LineWidth',1.5);
hold on;
plot(Hour,Best24.Ploss_hourly,'-o','LineWidth',1.5);
grid on;
xlabel('Hour');
ylabel('Active Power Loss (MW)');
title(sprintf('Base vs DG %.3f MW at Bus %d',BestDG_MW,BestBus));
legend('Base Case','Optimized DG','Location','best');
xticks(0:23);

%% 17) FIGURE 3 - 24-HOUR MINIMUM VOLTAGE
figure('Name','24-Hour Minimum Voltage','NumberTitle','off');
plot(Hour,Base.Vmin_hourly,'--o','LineWidth',1.5);
hold on;
plot(Hour,Best24.Vmin_hourly,'-o','LineWidth',1.5);
yline(VLOW,'r--','0.95 p.u. Limit','LineWidth',1.3);
yline(VHIGH,'r--','1.05 p.u. Limit','LineWidth',1.3);
grid on;
xlabel('Hour');
ylabel('Minimum Bus Voltage (p.u.)');
title('24-Hour Minimum Voltage');
legend('Base Case','Optimized DG','0.95 p.u.','1.05 p.u.','Location','best');
xticks(0:23);

%% 18) FIGURE 4 - OPTIMAL FEASIBLE DG SIZE PER BUS
PlotTable = sortrows(BestPerBus,'DG_Bus');
figure('Name','Optimal Feasible DG Size','NumberTitle','off');
bar(PlotTable.DG_Bus,PlotTable.DG_Size_MW);
grid on;
xlabel('Bus Number');
ylabel('Optimal Feasible DG Size (MW)');
title('Optimal Feasible DG Size for Each Candidate Bus');
xticks(2:33);

%% 19) FIGURE 5 - DAILY LOSS PER BUS
figure('Name','Daily Active Loss by Bus','NumberTitle','off');
bar(PlotTable.DG_Bus,PlotTable.DailyActiveLoss_MWh);
hold on;
yline(Base.DailyActiveLoss_MWh,'r--','Base Case','LineWidth',1.3);
plot(BestBus,GlobalBest.DailyActiveLoss_MWh,'rp', ...
    'MarkerSize',14,'MarkerFaceColor','r');
grid on;
xlabel('DG Bus');
ylabel('24-h Active Loss Energy (MWh)');
title('Minimum Daily Loss for Each Feasible DG Bus');
xticks(2:33);

%% 20) FIGURE 6 - WORST VOLTAGE PER BUS
figure('Name','Worst Voltage by Bus','NumberTitle','off');
bar(PlotTable.DG_Bus,PlotTable.WorstMinimumVoltage_pu);
hold on;
yline(VLOW,'r--','0.95 p.u.','LineWidth',1.3);
yline(VHIGH,'r--','1.05 p.u.','LineWidth',1.3);
grid on;
xlabel('DG Bus');
ylabel('Worst Minimum Voltage (p.u.)');
title('Worst 24-h Voltage at Best Feasible DG Size');
xticks(2:33);
ylim([0.94 1.055]);

%% 21) FIGURE 7 - FEASIBLE LOSS vs DG SIZE AT BEST BUS
BestBusSizeResults = AllFeasible(AllFeasible.DG_Bus==BestBus,:);
[~,ia] = unique(BestBusSizeResults.DG_Size_MW,'stable');
BestBusSizeResults = sortrows(BestBusSizeResults(ia,:),'DG_Size_MW');

figure('Name','Loss vs DG Size','NumberTitle','off');
plot(BestBusSizeResults.DG_Size_MW, ...
     BestBusSizeResults.DailyActiveLoss_MWh, ...
     '-o','LineWidth',1.5);
hold on;
plot(BestDG_MW,GlobalBest.DailyActiveLoss_MWh, ...
    'rp','MarkerSize',14,'MarkerFaceColor','r');
grid on;
xlabel('DG Size (MW)');
ylabel('24-h Active Loss Energy (MWh)');
title(sprintf('Feasible Loss vs DG Size at Bus %d',BestBus));

%% 22) FIGURE 8 - 3D VOLTAGE HEATMAP / SURFACE
% X-axis : Hour (0-23)
% Y-axis : Bus number (1-33)
% Z-axis : Voltage magnitude (p.u.)
% Surface color also represents voltage magnitude.

[HourGrid,BusGrid] = meshgrid(Hour,BusNumbers);

figure('Name','3D 24-Hour Voltage Heatmap','NumberTitle','off');

surf( ...
    HourGrid, ...
    BusGrid, ...
    Best24.VoltageProfiles, ...
    Best24.VoltageProfiles, ...
    'EdgeColor','none');

hold on;

% 0.95-p.u. lower-voltage constraint plane
surf( ...
    HourGrid, ...
    BusGrid, ...
    VLOW*ones(size(Best24.VoltageProfiles)), ...
    'FaceAlpha',0.12, ...
    'EdgeColor','none');

shading interp;
colorbar;
grid on;
colormap(flipud(colormap)); 
xlabel('Hour');
ylabel('Bus Number');
zlabel('Voltage Magnitude (p.u.)');

title(sprintf( ...
    '3D Voltage Profile: DG %.3f MW at Bus %d', ...
    BestDG_MW,BestBus));

view(45,30);

xlim([0 23]);
ylim([1 33]);

zMinPlot = min([VLOW; Best24.VoltageProfiles(:)]) - 0.005;
zMaxPlot = max([VHIGH; Best24.VoltageProfiles(:)]) + 0.005;
zlim([zMinPlot zMaxPlot]);

xticks(0:2:23);
yticks(1:2:33);

%% 23) NEW FIGURE - SAME AS REQUESTED IMAGE
% Fair location comparison at the WORST/PEAK hour:
% same DG size = 1 MW, same hour = 19:00.
% This is a diagnostic plot only and does not override the final
% variable-size 24-hour optimization.

PlotDG_Buses = [6 7 12 18 25 30 33];
PlotDG_MW = 1.00;
PlotHour = 19;
PlotHourIdx = find(Hour==PlotHour,1);

mpcPeakBase = mpc0;
mpcPeakBase.bus(:,PD) = Pbase*LoadMultiplier(PlotHourIdx);
mpcPeakBase.bus(:,QD) = Qbase*LoadMultiplier(PlotHourIdx);
rBasePeak = runpf(mpcPeakBase,mpopt);

if ~rBasePeak.success
    error('Peak-hour base case did not converge.');
end

PeakBaseV = rBasePeak.bus(:,VM);
PeakVoltageTable = table(BusNumbers,PeakBaseV, ...
    'VariableNames',{'Bus','BaseCase'});

figure('Name','Voltage Profiles for Different 1-MW DG Locations', ...
    'NumberTitle','off');
plot(BusNumbers,PeakBaseV,'k--','LineWidth',2);
hold on;
LegendText = {'Base Case'};

for k = 1:length(PlotDG_Buses)
    dgBus = PlotDG_Buses(k);
    mpc = mpcPeakBase;
    busRow = find(mpc.bus(:,BUS_I)==dgBus,1);
    mpc.bus(busRow,PD) = mpc.bus(busRow,PD)-PlotDG_MW;
    r = runpf(mpc,mpopt);

    if ~r.success
        warning('1-MW peak-hour case failed at Bus %d.',dgBus);
        continue;
    end

    V = r.bus(:,VM);
    plot(BusNumbers,V,'LineWidth',1.4);
    LegendText{end+1} = sprintf('DG at Bus %d',dgBus); %#ok<SAGROW>
    PeakVoltageTable.(sprintf('DG_Bus_%d',dgBus)) = V;
end

yline(VLOW,'r--','0.95 p.u. Limit','LineWidth',1.3);
yline(VHIGH,'r--','1.05 p.u. Limit','LineWidth',1.3);
grid on;
xlabel('Bus Number');
ylabel('Voltage Magnitude (p.u.)');
title(sprintf('Voltage Profiles for Different 1-MW DG Locations at %02d:00',PlotHour));
legend(LegendText,'Location','best');
xlim([1 33]);
ylim([0.89 1.055]);
xticks(1:2:33);

%% 24) EXCEL OUTPUT - FIXED PATH AND CLEAN SHEETS
% Save to Documents, not Program Files.
% Timestamp avoids overwrite and permission conflicts.

UserFolder = getenv('USERPROFILE');
OutputFolder = fullfile(UserFolder,'Documents','IEEE33_DG_Results');
if ~exist(OutputFolder,'dir')
    mkdir(OutputFolder);
end

TimeStamp = datestr(now,'yyyymmdd_HHMMSS');
OutputFile = fullfile(OutputFolder, ...
    ['DG_24h_Final_Analysis_' TimeStamp '.xlsx']);

Parameter = { ...
    'Network'; ...
    'Load profile source'; ...
    'Time horizon'; ...
    'Time step'; ...
    'Voltage hard constraint'; ...
    'DG power factor'; ...
    'Coarse DG step'; ...
    'Fine DG step'; ...
    'Maximum tested DG size'; ...
    'Primary objective'; ...
    'Secondary criterion 1'; ...
    'Secondary criterion 2'; ...
    'Secondary criterion 3'; ...
    'Branch thermal loading'};

Value = { ...
    'case33mg'; ...
    'Sustainability 2020, 12, 6154, Table A1'; ...
    '24 hours'; ...
    '1 hour'; ...
    '0.95 <= V <= 1.05 p.u. at every bus and hour'; ...
    sprintf('%.2f',DG_PF); ...
    sprintf('%.3f MW',DG_CoarseStep_MW); ...
    sprintf('%.3f MW',DG_FineStep_MW); ...
    sprintf('%.3f MW',DG_Max_MW); ...
    'Minimum 24-h active-loss energy'; ...
    'Minimum time-weighted voltage deviation'; ...
    'Higher worst minimum voltage'; ...
    'Minimum 24-h reactive-loss energy'; ...
    'N/A unless RATE_A > 0'};

MethodologyTable = table(Parameter,Value);

BestVoltageTable = array2table(Best24.VoltageProfiles, ...
    'VariableNames',compose('Hour_%02d',Hour));
BestVoltageTable.Bus = BusNumbers;
BestVoltageTable = movevars(BestVoltageTable,'Bus','Before',1);

writetable(MethodologyTable,OutputFile,'Sheet','README');
writetable(LoadProfileTable,OutputFile,'Sheet','Load_Profile');
writetable(Base24hTable,OutputFile,'Sheet','Base_24h');
writetable(SearchSummary,OutputFile,'Sheet','Search_Summary');
writetable(CoarseFeasible,OutputFile,'Sheet','Feasible_Coarse');
writetable(FineFeasible,OutputFile,'Sheet','Feasible_Fine');
writetable(Ranking,OutputFile,'Sheet','Best_Feasible_Per_Bus');
writetable(GlobalBest,OutputFile,'Sheet','Global_Best');
writetable(Final24hTable,OutputFile,'Sheet','Final_24h');
writetable(BestVoltageTable,OutputFile,'Sheet','Final_Voltages');
writetable(PeakVoltageTable,OutputFile,'Sheet','PeakHour_1MW_Profiles');

fprintf('\n============================================================\n');
fprintf('DONE\n');
fprintf('============================================================\n');
fprintf('Only 24-hour voltage-feasible cases entered the ranking.\n');
fprintf('Excel saved to:\n%s\n',OutputFile);
fprintf('============================================================\n');

%% ============================================================
% LOCAL FUNCTION 1 - EVALUATE ONE BUS + DG SIZE FOR 24 HOURS
%% ============================================================
function R = evaluate_case_24h( ...
    mpc0,dgBus,Pdg,Qdg,Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
    VLOW,VHIGH,VTOL,mpopt,HourOrder,EnforceVoltage)

define_constants;

nHours = length(Hour);
nBuses = size(mpc0.bus,1);

Ploss = NaN(nHours,1);
Qloss = NaN(nHours,1);
Vmin = NaN(nHours,1);
Vmax = NaN(nHours,1);
VminBus = NaN(nHours,1);
VD = NaN(nHours,1);
UVcount = NaN(nHours,1);
OVcount = NaN(nHours,1);
MaxBranchMVA_hour = NaN(nHours,1);
MaxBranchLoading_hour = NaN(nHours,1);
VoltageProfiles = NaN(nBuses,nHours);

R.Converged = true;
R.VoltageFeasible24h = true;
R.RejectedAtHour = NaN;

if dgBus > 0
    dgRow = find(mpc0.bus(:,BUS_I)==dgBus,1);
    if isempty(dgRow)
        error('DG Bus %d was not found.',dgBus);
    end
else
    dgRow = [];
end

for kk = 1:length(HourOrder)
    h = HourOrder(kk);
    mpc = mpc0;

    % Hourly loading
    mpc.bus(:,PD) = Pbase*LoadMultiplier(h);
    mpc.bus(:,QD) = Qbase*LoadMultiplier(h);

    % DG as negative load
    if dgBus > 0
        mpc.bus(dgRow,PD) = mpc.bus(dgRow,PD)-Pdg;
        mpc.bus(dgRow,QD) = mpc.bus(dgRow,QD)-Qdg;
    end

    res = runpf(mpc,mpopt);

    if ~res.success
        R.Converged = false;
        R.VoltageFeasible24h = false;
        R.RejectedAtHour = Hour(h);
        return;
    end

    V = res.bus(:,VM);
    VoltageProfiles(:,h) = V;

    [Vmin(h),idx] = min(V);
    VminBus(h) = res.bus(idx,BUS_I);
    Vmax(h) = max(V);

    VD(h) = sum(abs(1-V));
    UVcount(h) = sum(V < VLOW-VTOL);
    OVcount(h) = sum(V > VHIGH+VTOL);

    % HARD rejection
    if EnforceVoltage && ...
       (any(V < VLOW-VTOL) || any(V > VHIGH+VTOL))
        R.VoltageFeasible24h = false;
        R.RejectedAtHour = Hour(h);
        return;
    end

    active = find(res.branch(:,BR_STATUS)==1);

    Ploss(h) = sum(res.branch(active,PF)+res.branch(active,PT));
    Qloss(h) = sum(res.branch(active,QF)+res.branch(active,QT));

    Sf = sqrt(res.branch(active,PF).^2 + res.branch(active,QF).^2);
    St = sqrt(res.branch(active,PT).^2 + res.branch(active,QT).^2);
    Smax = max(Sf,St);
    MaxBranchMVA_hour(h) = max(Smax);

    RateA = res.branch(active,RATE_A);
    validRating = RateA > 0;
    if any(validRating)
        loading = 100*Smax(validRating)./RateA(validRating);
        MaxBranchLoading_hour(h) = max(loading);
    end
end

R.VoltageFeasible24h = ...
    all(Vmin >= VLOW-VTOL) && all(Vmax <= VHIGH+VTOL);

R.DailyActiveLoss_MWh = sum(Ploss.*dt_h);
R.DailyReactiveLoss_MVArh = sum(Qloss.*dt_h);
R.VoltageDeviation_pu_h = sum(VD.*dt_h);
R.UnderVoltageBusHours = sum(UVcount.*dt_h);
R.OverVoltageBusHours = sum(OVcount.*dt_h);

[R.WorstMinimumVoltage_pu,idx] = min(Vmin);
R.HourWorstVoltage = Hour(idx);
[R.BestMinimumVoltage_pu,idx] = max(Vmin);
R.HourBestVoltage = Hour(idx);

[R.MinimumHourlyLoss_MW,idx] = min(Ploss);
R.HourMinimumLoss = Hour(idx);
[R.MaximumHourlyLoss_MW,idx] = max(Ploss);
R.HourMaximumLoss = Hour(idx);

R.MaxBranchApparentPower_MVA = max(MaxBranchMVA_hour);
if all(isnan(MaxBranchLoading_hour))
    R.MaxBranchLoading_percent = NaN;
else
    R.MaxBranchLoading_percent = max(MaxBranchLoading_hour,[],'omitnan');
end

R.Ploss_hourly = Ploss;
R.Qloss_hourly = Qloss;
R.Vmin_hourly = Vmin;
R.Vmax_hourly = Vmax;
R.VminBus_hourly = VminBus;
R.VoltageDeviation_hourly = VD;
R.UnderVoltageBuses_hourly = UVcount;
R.OverVoltageBuses_hourly = OVcount;
R.VoltageProfiles = VoltageProfiles;
end

%% LOCAL FUNCTION 2 - DG Q FROM PF
function Qdg = dg_q_from_pf(Pdg,PF)
if abs(PF-1) < 1e-12
    Qdg = 0;
else
    Qdg = Pdg*tan(acos(PF));
end
end

%% LOCAL FUNCTION 3 - RESULT VECTOR
function v = result_vector(dgBus,Pdg,R,BaseDailyLoss_MWh)
LossReduction = 100*(BaseDailyLoss_MWh-R.DailyActiveLoss_MWh)/BaseDailyLoss_MWh;

v = [ ...
    dgBus, ...                              % 1
    Pdg, ...                                % 2
    R.DailyActiveLoss_MWh, ...              % 3
    LossReduction, ...                      % 4
    R.DailyReactiveLoss_MVArh, ...          % 5
    R.VoltageDeviation_pu_h, ...            % 6
    R.WorstMinimumVoltage_pu, ...           % 7
    R.HourWorstVoltage, ...                 % 8
    R.BestMinimumVoltage_pu, ...            % 9
    R.HourBestVoltage, ...                  % 10
    R.MinimumHourlyLoss_MW, ...             % 11
    R.HourMinimumLoss, ...                  % 12
    R.MaximumHourlyLoss_MW, ...             % 13
    R.HourMaximumLoss, ...                  % 14
    R.UnderVoltageBusHours, ...             % 15
    R.OverVoltageBusHours, ...              % 16
    R.MaxBranchApparentPower_MVA, ...       % 17
    R.MaxBranchLoading_percent ];           % 18
end

%% LOCAL FUNCTION 4 - TABLE FROM NUMERIC RESULT MATRIX
function T = make_result_table(M)
if isempty(M)
    T = empty_result_table();
    return;
end

T = array2table(M,'VariableNames',{ ...
    'DG_Bus', ...
    'DG_Size_MW', ...
    'DailyActiveLoss_MWh', ...
    'LossReduction_percent', ...
    'DailyReactiveLoss_MVArh', ...
    'VoltageDeviation_pu_h', ...
    'WorstMinimumVoltage_pu', ...
    'HourWorstVoltage', ...
    'BestMinimumVoltage_pu', ...
    'HourBestVoltage', ...
    'MinimumHourlyLoss_MW', ...
    'HourMinimumLoss', ...
    'MaximumHourlyLoss_MW', ...
    'HourMaximumLoss', ...
    'UnderVoltageBusHours', ...
    'OverVoltageBusHours', ...
    'MaxBranchApparentPower_MVA', ...
    'MaxBranchLoading_percent'});

T.VoltageFeasible24h = true(height(T),1);
end

%% LOCAL FUNCTION 5 - EMPTY RESULT TABLE
function T = empty_result_table()
T = table( ...
    zeros(0,1),zeros(0,1),zeros(0,1),zeros(0,1), ...
    zeros(0,1),zeros(0,1),zeros(0,1),zeros(0,1), ...
    zeros(0,1),zeros(0,1),zeros(0,1),zeros(0,1), ...
    zeros(0,1),zeros(0,1),zeros(0,1),zeros(0,1), ...
    zeros(0,1),zeros(0,1),false(0,1), ...
    'VariableNames',{ ...
    'DG_Bus', ...
    'DG_Size_MW', ...
    'DailyActiveLoss_MWh', ...
    'LossReduction_percent', ...
    'DailyReactiveLoss_MVArh', ...
    'VoltageDeviation_pu_h', ...
    'WorstMinimumVoltage_pu', ...
    'HourWorstVoltage', ...
    'BestMinimumVoltage_pu', ...
    'HourBestVoltage', ...
    'MinimumHourlyLoss_MW', ...
    'HourMinimumLoss', ...
    'MaximumHourlyLoss_MW', ...
    'HourMaximumLoss', ...
    'UnderVoltageBusHours', ...
    'OverVoltageBusHours', ...
    'MaxBranchApparentPower_MVA', ...
    'MaxBranchLoading_percent', ...
    'VoltageFeasible24h'});
end

%% LOCAL FUNCTION 6 - RANK FEASIBLE CASES
function T = rank_feasible_table(T)
T = sortrows( ...
    T, ...
    {'DailyActiveLoss_MWh', ...
     'VoltageDeviation_pu_h', ...
     'WorstMinimumVoltage_pu', ...
     'UnderVoltageBusHours', ...
     'DailyReactiveLoss_MVArh'}, ...
    {'ascend','ascend','descend','ascend','ascend'});
end
