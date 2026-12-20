clear;
clc;
close all;

define_constants;

%% ============================================================
% IEEE 33-BUS - 24-HOUR COMPARISON
%   CASE A: NO DG
%   CASE B: ONE OPTIMAL DG
%   CASE C: TWO OPTIMAL DGs
%
% Network:
%   case33mg.m
%
% 24-hour active-load profile:
%   Sustainability 2020, 12, 6154, Table A1
%
% HARD CONSTRAINT FOR ALL DG SOLUTIONS:
%   0.95 <= V <= 1.05 p.u.
%   at EVERY bus and EVERY hour.
%
% Any DG solution violating the voltage constraint is REJECTED.
%
% Ranking among FEASIBLE solutions:
%   1) Minimum 24-h active-loss energy [MWh]
%   2) Minimum time-weighted voltage deviation [p.u.-h]
%   3) Higher worst minimum voltage
%   4) Minimum under-voltage bus-hours
%   5) Minimum 24-h reactive-loss energy [MVArh]
%   6) No branch overload if RATE_A is available
%
% Search strategy:
%   ONE DG:
%       Full bus search + coarse/fine size search.
%
%   TWO DGs:
%       Stage 1: all 496 bus pairs are screened using several
%                total-DG levels and power-split ratios.
%       Stage 2: the best bus pairs are refined using coordinate
%                size optimization.
%       Stage 3: local 2-D fine search around the best size pair.
%
% This avoids an impractically large exhaustive 4-D search while
% still testing ALL bus pairs before the final refinement.
%
% MATLAB / MATPOWER:
%   MATLAB R2021a + MATPOWER compatible.
%% ============================================================


%% ============================================================
% 1. LOAD NETWORK
%% ============================================================

mpc0 = case33mg();

mpopt = mpoption( ...
    'verbose',0, ...
    'out.all',0);

nBuses = size(mpc0.bus,1);
BusNumbers = mpc0.bus(:,BUS_I);


%% ============================================================
% 2. ORIGINAL LOADS
%% ============================================================

Pbase = mpc0.bus(:,PD);
Qbase = mpc0.bus(:,QD);

Pbase_total_MW = sum(Pbase);
Qbase_total_MVAr = sum(Qbase);

fprintf('\n');
fprintf('============================================================\n');
fprintf('ORIGINAL case33mg DATA\n');
fprintf('============================================================\n');
fprintf('Total Active Load   = %.4f MW\n',Pbase_total_MW);
fprintf('Total Reactive Load = %.4f MVAr\n',Qbase_total_MVAr);
fprintf('============================================================\n');


%% ============================================================
% 3. PUBLISHED 24-HOUR LOAD PROFILE
%% ============================================================

Hour = (0:23)';

P24_kW = [ ...
    2950; 2800; 2650; 2500; 2450; 2400; ...
    2450; 2550; 2650; 3000; 3300; 3450; ...
    3500; 3350; 3250; 3150; 3150; 3300; ...
    3700; 3715; 3650; 3600; 3400; 3200 ];

SourcePeak_kW = max(P24_kW);
CasePeak_kW = Pbase_total_MW*1000;

if abs(SourcePeak_kW-CasePeak_kW) > 1
    warning('Published profile peak does not match case33mg peak load.');
end

LoadMultiplier = P24_kW/SourcePeak_kW;

dt_h = ones(24,1);

Ptotal_hourly_MW = Pbase_total_MW.*LoadMultiplier;
Qtotal_hourly_MVAr = Qbase_total_MVAr.*LoadMultiplier;

LoadProfileTable = table( ...
    Hour,P24_kW,LoadMultiplier,dt_h, ...
    Ptotal_hourly_MW,Qtotal_hourly_MVAr, ...
    'VariableNames',{ ...
    'Hour','PublishedActiveLoad_kW','LoadMultiplier','TimeStep_h', ...
    'SystemActiveLoad_MW','SystemReactiveLoad_MVAr'});


%% ============================================================
% 4. HARD CONSTRAINTS
%% ============================================================

VLOW = 0.95;
VHIGH = 1.05;

% numerical solver tolerance only
VTOL = 1e-6;

DG_PF = 1.00;


%% ============================================================
% 5. BRANCH-RATING CHECK
%% ============================================================

active0 = find(mpc0.branch(:,BR_STATUS)==1);
RateA0 = mpc0.branch(active0,RATE_A);

HasBranchRatings = any(RateA0 > 0);

if ~HasBranchRatings
    fprintf('\nWARNING:\n');
    fprintf('case33mg RATE_A values are zero.\n');
    fprintf('Thermal overload percentage cannot be verified.\n');
    fprintf('Maximum branch apparent power (MVA) will be reported instead.\n');
end


%% ============================================================
% 6. CRITICAL HOURS FIRST
%
% Peak load -> strongest undervoltage risk.
% Minimum load -> strongest overvoltage risk.
% Accepted solutions are still checked over ALL 24 hours.
%% ============================================================

[~,PeakIdx] = max(P24_kW);
[~,MinLoadIdx] = min(P24_kW);

CriticalOrder = unique( ...
    [PeakIdx,MinLoadIdx,1:24], ...
    'stable');


%% ============================================================
% 7. CASE A - NO DG / BASE CASE
%% ============================================================

fprintf('\nRunning 24-hour BASE CASE...\n');

Base = evaluate_multi_dg_24h( ...
    mpc0,[],[],[], ...
    Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
    VLOW,VHIGH,VTOL,mpopt,1:24,false);

fprintf('\n');
fprintf('============================================================\n');
fprintf('CASE A - NO DG\n');
fprintf('============================================================\n');
fprintf('Daily Active Loss Energy   = %.6f MWh\n',Base.DailyActiveLoss_MWh);
fprintf('Daily Reactive Loss Energy = %.6f MVArh\n',Base.DailyReactiveLoss_MVArh);
fprintf('Worst Minimum Voltage      = %.6f p.u. at %02d:00\n', ...
    Base.WorstMinimumVoltage_pu,Base.HourWorstVoltage);
fprintf('Voltage Deviation          = %.6f p.u.-h\n', ...
    Base.VoltageDeviation_pu_h);
fprintf('Under-Voltage Bus-Hours    = %.0f\n', ...
    Base.UnderVoltageBusHours);
fprintf('============================================================\n');

%%% newest added code (iteration history)

OneIterationHistory = [1];
OneFitnessHistory = [Base.DailyActiveLoss_MWh];
OneIterationCounter = 1;
OneBestFitnessSoFar = Base.DailyActiveLoss_MWh;

OneIterationHistory = [1];
OneFitnessHistory = [Base.DailyActiveLoss_MWh];
OneIterationCounter = 1;
OneBestFitnessSoFar = Base.DailyActiveLoss_MWh;

%% ============================================================
% 8. CASE B - ONE OPTIMAL DG
%
% Full bus search.
% Coarse: 0.05 MW
% Fine  : 0.01 MW around best feasible coarse size.
%% ============================================================

fprintf('\n');
fprintf('============================================================\n');
fprintf('CASE B - ONE DG OPTIMIZATION\n');
fprintf('============================================================\n');

DG_Buses = (2:33)';

One_CoarseStep_MW = 0.05;
One_FineStep_MW = 0.01;
One_FineWindow_MW = 0.05;
DG_Max_MW = Pbase_total_MW;

One_CoarseSizes = ...
    (One_CoarseStep_MW:One_CoarseStep_MW:DG_Max_MW)';

if abs(One_CoarseSizes(end)-DG_Max_MW) > 1e-9
    One_CoarseSizes = [One_CoarseSizes; DG_Max_MW];
end

One_CoarseSizes = unique(One_CoarseSizes);

OneCoarse = empty_one_result_table();

for b = 1:length(DG_Buses)

    dgBus = DG_Buses(b);

    fprintf('1-DG coarse: Bus %d ...\n',dgBus);

    for s = 1:length(One_CoarseSizes)

        Pdg = One_CoarseSizes(s);
        Qdg = dg_q_from_pf(Pdg,DG_PF);

        R = evaluate_multi_dg_24h( ...
            mpc0,dgBus,Pdg,Qdg, ...
            Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
            VLOW,VHIGH,VTOL,mpopt,CriticalOrder,true);

        OneIterationCounter = OneIterationCounter + 1;
        if solution_accepted(R,HasBranchRatings)
            if R.DailyActiveLoss_MWh < OneBestFitnessSoFar
                OneBestFitnessSoFar = R.DailyActiveLoss_MWh;
            end

            T = one_result_row( ...
                dgBus,Pdg,R,Base.DailyActiveLoss_MWh);

            OneCoarse = [OneCoarse; T]; %#ok<AGROW>

        end
        OneIterationHistory(end+1,1) = OneIterationCounter;
        OneFitnessHistory(end+1,1) = OneBestFitnessSoFar;

    end

end

if isempty(OneCoarse)
    error('No feasible one-DG solution found.');
end


%% Best coarse size per bus

OneCoarseBest = empty_one_result_table();

for b = 1:length(DG_Buses)

    dgBus = DG_Buses(b);

    temp = OneCoarse(OneCoarse.DG_Bus==dgBus,:);

    if isempty(temp)
        continue;
    end

    temp = rank_one_table(temp);

    OneCoarseBest = ...
        [OneCoarseBest; temp(1,:)]; %#ok<AGROW>

end


%% Fine one-DG search

OneFine = empty_one_result_table();

for b = 1:height(OneCoarseBest)

    dgBus = OneCoarseBest.DG_Bus(b);
    coarseSize = OneCoarseBest.DG_Size_MW(b);

    fineMin = max(One_FineStep_MW, ...
        coarseSize-One_FineWindow_MW);

    fineMax = min(DG_Max_MW, ...
        coarseSize+One_FineWindow_MW);

    FineSizes = unique( ...
        [(fineMin:One_FineStep_MW:fineMax)'; ...
         coarseSize]);

    fprintf('1-DG fine: Bus %d around %.3f MW ...\n', ...
        dgBus,coarseSize);

    for s = 1:length(FineSizes)

        Pdg = FineSizes(s);
        Qdg = dg_q_from_pf(Pdg,DG_PF);

        R = evaluate_multi_dg_24h( ...
            mpc0,dgBus,Pdg,Qdg, ...
            Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
            VLOW,VHIGH,VTOL,mpopt,CriticalOrder,true);

       OneIterationCounter = OneIterationCounter + 1;
        if solution_accepted(R,HasBranchRatings)
            if R.DailyActiveLoss_MWh < OneBestFitnessSoFar
                OneBestFitnessSoFar = R.DailyActiveLoss_MWh;
            end

            T = one_result_row( ...
                dgBus,Pdg,R,Base.DailyActiveLoss_MWh);

            OneFine = [OneFine; T]; %#ok<AGROW>

        end
        OneIterationHistory(end+1,1) = OneIterationCounter;
        OneFitnessHistory(end+1,1) = OneBestFitnessSoFar;

    end

end


%% Final one-DG optimum

OneAll = [OneCoarse; OneFine];

OneBestPerBus = empty_one_result_table();

for b = 1:length(DG_Buses)

    dgBus = DG_Buses(b);

    temp = OneAll(OneAll.DG_Bus==dgBus,:);

    if isempty(temp)
        continue;
    end

    [~,ia] = unique(temp.DG_Size_MW,'stable');
    temp = temp(ia,:);

    temp = rank_one_table(temp);

    OneBestPerBus = ...
        [OneBestPerBus; temp(1,:)]; %#ok<AGROW>

end

OneRanking = rank_one_table(OneBestPerBus);

OneBest = OneRanking(1,:);

OneBus = OneBest.DG_Bus;
OneP_MW = OneBest.DG_Size_MW;
OneQ_MVAr = dg_q_from_pf(OneP_MW,DG_PF);

One24 = evaluate_multi_dg_24h( ...
    mpc0,OneBus,OneP_MW,OneQ_MVAr, ...
    Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
    VLOW,VHIGH,VTOL,mpopt,1:24,false);

fprintf('\n');
fprintf('ONE DG RESULT\n');
fprintf('Bus              = %d\n',OneBus);
fprintf('DG Size          = %.3f MW\n',OneP_MW);
fprintf('Daily Active Loss= %.6f MWh\n',OneBest.DailyActiveLoss_MWh);
fprintf('Loss Reduction   = %.2f %%\n',OneBest.LossReduction_percent);
fprintf('Worst Vmin       = %.6f p.u.\n',OneBest.WorstMinimumVoltage_pu);


%% ============================================================
% 9. CASE C - TWO DGs
%
% We test ALL 496 distinct bus pairs.
%
% SCREENING:
%   Several total DG levels are tested.
%   Several P1/Ptotal split ratios are tested.
%
% Then the best pairs are refined with coordinate search
% and finally with a local 2-D fine search.
%% ============================================================
%% iteration history for 2 dg   newest added code #2
TwoIterationHistory = [1];
TwoFitnessHistory = [Base.DailyActiveLoss_MWh];
TwoIterationCounter = 1;
TwoBestFitnessSoFar = Base.DailyActiveLoss_MWh;

TwoIterationCounter = TwoIterationCounter + 1;

if solution_accepted(R,HasBranchRatings)

    if R.DailyActiveLoss_MWh < TwoBestFitnessSoFar

        TwoBestFitnessSoFar = R.DailyActiveLoss_MWh;

    end

end

TwoIterationHistory(end+1,1) = TwoIterationCounter;
TwoFitnessHistory(end+1,1) = TwoBestFitnessSoFar;

fprintf('\n');
fprintf('============================================================\n');
fprintf('CASE C - TWO DG OPTIMIZATION\n');
fprintf('============================================================\n');

BusPairs = nchoosek(DG_Buses,2);

nPairs = size(BusPairs,1);

fprintf('Distinct bus pairs = %d\n',nPairs);


%% ------------------------------------------------------------
% 9A. ALL-PAIR SCREENING
%
% Total-DG levels are centered around the one-DG optimum.
% This is only a LOCATION screening stage.
%% ------------------------------------------------------------

ScreenTotalFactors = [0.75 1.00 1.25 1.50];

ScreenTotalSizes = ...
    OneP_MW * ScreenTotalFactors;

ScreenTotalSizes = max(0.20, ...
    min(ScreenTotalSizes,2*DG_Max_MW));

ScreenTotalSizes = unique(round(ScreenTotalSizes,3));

% Power split:
% P1 = ratio * Ptotal
% P2 = (1-ratio) * Ptotal
ScreenRatios = [0.25 0.50 0.75];

PairScreen = empty_two_result_table();

fprintf('\nALL-PAIR SCREENING...\n');

for p = 1:nPairs

    bus1 = BusPairs(p,1);
    bus2 = BusPairs(p,2);

    if mod(p,25)==0 || p==1 || p==nPairs
        fprintf('Screening pair %d/%d: (%d,%d)\n', ...
            p,nPairs,bus1,bus2);
    end

    BestPairTemp = empty_two_result_table();

    for t = 1:length(ScreenTotalSizes)

        Ptotal = ScreenTotalSizes(t);

        for r = 1:length(ScreenRatios)

            ratio = ScreenRatios(r);

            P1 = ratio*Ptotal;
            P2 = (1-ratio)*Ptotal;

            Q1 = dg_q_from_pf(P1,DG_PF);
            Q2 = dg_q_from_pf(P2,DG_PF);

            R = evaluate_multi_dg_24h( ...
                mpc0,[bus1 bus2],[P1 P2],[Q1 Q2], ...
                Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
                VLOW,VHIGH,VTOL,mpopt,CriticalOrder,true);

            TwoIterationCounter = TwoIterationCounter + 1;
            if solution_accepted(R,HasBranchRatings)
                if R.DailyActiveLoss_MWh < TwoBestFitnessSoFar
                    TwoBestFitnessSoFar = R.DailyActiveLoss_MWh;
                end

                T = two_result_row( ...
                    bus1,bus2,P1,P2,R, ...
                    Base.DailyActiveLoss_MWh);

                BestPairTemp = ...
                    [BestPairTemp; T]; %#ok<AGROW>

            end
            TwoIterationHistory(end+1,1) = TwoIterationCounter;
            TwoFitnessHistory(end+1,1) = TwoBestFitnessSoFar;

        end

    end

    if ~isempty(BestPairTemp)

        BestPairTemp = rank_two_table(BestPairTemp);

        PairScreen = ...
            [PairScreen; BestPairTemp(1,:)]; %#ok<AGROW>

    end

end

if isempty(PairScreen)
    error(['No feasible two-DG pair was found during screening. ' ...
           'Increase screening total-DG levels.']);
end

PairScreen = rank_two_table(PairScreen);


%% ------------------------------------------------------------
% 9B. SELECT BEST PAIRS FOR SIZE REFINEMENT
%% ------------------------------------------------------------

TopPairsToRefine = min(12,height(PairScreen));

TopPairTable = PairScreen(1:TopPairsToRefine,:);

fprintf('\nTop %d bus pairs selected for size refinement.\n', ...
    TopPairsToRefine);

disp(TopPairTable(:,{ ...
    'DG1_Bus','DG2_Bus','DG1_Size_MW','DG2_Size_MW', ...
    'DailyActiveLoss_MWh','WorstMinimumVoltage_pu'}));


%% ------------------------------------------------------------
% 9C. COORDINATE SIZE OPTIMIZATION
%
% For each shortlisted pair:
%   - optimize DG1 while DG2 fixed
%   - optimize DG2 while DG1 fixed
%   - repeat
%
% This is much faster than a full size1 x size2 grid.
%% ------------------------------------------------------------

CoordStep_MW = 0.05;
CoordSizes = (0.05:CoordStep_MW:DG_Max_MW)';

CoordIterations = 3;

PairCoord = empty_two_result_table();

for p = 1:height(TopPairTable)

    bus1 = TopPairTable.DG1_Bus(p);
    bus2 = TopPairTable.DG2_Bus(p);

    P1 = TopPairTable.DG1_Size_MW(p);
    P2 = TopPairTable.DG2_Size_MW(p);

    fprintf('\nCoordinate refine pair (%d,%d), start %.3f + %.3f MW\n', ...
        bus1,bus2,P1,P2);

    BestCurrent = TopPairTable(p,:);

    for iter = 1:CoordIterations

        %% Optimize P1 with P2 fixed

        Temp1 = empty_two_result_table();

        for s = 1:length(CoordSizes)

            P1test = CoordSizes(s);

            Q1 = dg_q_from_pf(P1test,DG_PF);
            Q2 = dg_q_from_pf(P2,DG_PF);

            R = evaluate_multi_dg_24h( ...
                mpc0,[bus1 bus2],[P1test P2],[Q1 Q2], ...
                Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
                VLOW,VHIGH,VTOL,mpopt,CriticalOrder,true);

            TwoIterationCounter = TwoIterationCounter + 1;
            if solution_accepted(R,HasBranchRatings)
                if R.DailyActiveLoss_MWh < TwoBestFitnessSoFar
                    TwoBestFitnessSoFar = R.DailyActiveLoss_MWh;
                end

                T = two_result_row( ...
                    bus1,bus2,P1test,P2,R, ...
                    Base.DailyActiveLoss_MWh);

                Temp1 = [Temp1; T]; %#ok<AGROW>

            end
            TwoIterationHistory(end+1,1) = TwoIterationCounter;
            TwoFitnessHistory(end+1,1) = TwoBestFitnessSoFar;

        end

        if ~isempty(Temp1)
            Temp1 = rank_two_table(Temp1);
            BestCurrent = Temp1(1,:);
            P1 = BestCurrent.DG1_Size_MW;
            P2 = BestCurrent.DG2_Size_MW;
        end


        %% Optimize P2 with P1 fixed

        Temp2 = empty_two_result_table();

        for s = 1:length(CoordSizes)

            P2test = CoordSizes(s);

            Q1 = dg_q_from_pf(P1,DG_PF);
            Q2 = dg_q_from_pf(P2test,DG_PF);

            R = evaluate_multi_dg_24h( ...
                mpc0,[bus1 bus2],[P1 P2test],[Q1 Q2], ...
                Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
                VLOW,VHIGH,VTOL,mpopt,CriticalOrder,true);

            if solution_accepted(R,HasBranchRatings)

                T = two_result_row( ...
                    bus1,bus2,P1,P2test,R, ...
                    Base.DailyActiveLoss_MWh);

                Temp2 = [Temp2; T]; %#ok<AGROW>

            end

        end

        if ~isempty(Temp2)
            Temp2 = rank_two_table(Temp2);
            BestCurrent = Temp2(1,:);
            P1 = BestCurrent.DG1_Size_MW;
            P2 = BestCurrent.DG2_Size_MW;
        end

        fprintf('  Iteration %d -> %.3f + %.3f MW, loss %.6f MWh\n', ...
            iter,P1,P2,BestCurrent.DailyActiveLoss_MWh);

    end

    PairCoord = [PairCoord; BestCurrent]; %#ok<AGROW>

end

PairCoord = rank_two_table(PairCoord);


%% ------------------------------------------------------------
% 9D. LOCAL 2-D FINE SEARCH
%
% Only around the best coordinate-refined pairs.
%% ------------------------------------------------------------

TopCoordToFine = min(5,height(PairCoord));

Fine2D_Step_MW = 0.01;
Fine2D_Window_MW = 0.08;

PairFine = empty_two_result_table();

for p = 1:TopCoordToFine

    bus1 = PairCoord.DG1_Bus(p);
    bus2 = PairCoord.DG2_Bus(p);

    centerP1 = PairCoord.DG1_Size_MW(p);
    centerP2 = PairCoord.DG2_Size_MW(p);

    P1min = max(Fine2D_Step_MW, ...
        centerP1-Fine2D_Window_MW);

    P1max = min(DG_Max_MW, ...
        centerP1+Fine2D_Window_MW);

    P2min = max(Fine2D_Step_MW, ...
        centerP2-Fine2D_Window_MW);

    P2max = min(DG_Max_MW, ...
        centerP2+Fine2D_Window_MW);

    P1set = unique( ...
        [(P1min:Fine2D_Step_MW:P1max)';centerP1]);

    P2set = unique( ...
        [(P2min:Fine2D_Step_MW:P2max)';centerP2]);

    fprintf('\n2-D fine pair (%d,%d) around %.3f + %.3f MW\n', ...
        bus1,bus2,centerP1,centerP2);

    for i = 1:length(P1set)

        for j = 1:length(P2set)

            P1 = P1set(i);
            P2 = P2set(j);

            Q1 = dg_q_from_pf(P1,DG_PF);
            Q2 = dg_q_from_pf(P2,DG_PF);

            R = evaluate_multi_dg_24h( ...
                mpc0,[bus1 bus2],[P1 P2],[Q1 Q2], ...
                Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
                VLOW,VHIGH,VTOL,mpopt,CriticalOrder,true);

            TwoIterationCounter = TwoIterationCounter + 1;
            if solution_accepted(R,HasBranchRatings)
                if R.DailyActiveLoss_MWh < TwoBestFitnessSoFar
                    TwoBestFitnessSoFar = R.DailyActiveLoss_MWh;
                end

                T = two_result_row( ...
                    bus1,bus2,P1,P2,R, ...
                    Base.DailyActiveLoss_MWh);

                PairFine = [PairFine; T]; %#ok<AGROW>

            end
            TwoIterationHistory(end+1,1) = TwoIterationCounter;
            TwoFitnessHistory(end+1,1) = TwoBestFitnessSoFar;

        end

    end

end


%% ------------------------------------------------------------
% 9E. FINAL TWO-DG OPTIMUM
%% ------------------------------------------------------------

TwoCandidates = [PairCoord; PairFine];

TwoRanking = rank_two_table(TwoCandidates);

TwoBest = TwoRanking(1,:);

TwoBus1 = TwoBest.DG1_Bus;
TwoBus2 = TwoBest.DG2_Bus;

TwoP1_MW = TwoBest.DG1_Size_MW;
TwoP2_MW = TwoBest.DG2_Size_MW;

TwoQ1_MVAr = dg_q_from_pf(TwoP1_MW,DG_PF);
TwoQ2_MVAr = dg_q_from_pf(TwoP2_MW,DG_PF);

Two24 = evaluate_multi_dg_24h( ...
    mpc0,[TwoBus1 TwoBus2], ...
    [TwoP1_MW TwoP2_MW], ...
    [TwoQ1_MVAr TwoQ2_MVAr], ...
    Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
    VLOW,VHIGH,VTOL,mpopt,1:24,false);

fprintf('\n');
fprintf('============================================================\n');
fprintf('TWO DG RESULT\n');
fprintf('============================================================\n');
fprintf('DG 1 Bus / Size       = %d / %.3f MW\n', ...
    TwoBus1,TwoP1_MW);
fprintf('DG 2 Bus / Size       = %d / %.3f MW\n', ...
    TwoBus2,TwoP2_MW);
fprintf('Total DG Capacity     = %.3f MW\n', ...
    TwoP1_MW+TwoP2_MW);
fprintf('Daily Active Loss     = %.6f MWh\n', ...
    TwoBest.DailyActiveLoss_MWh);
fprintf('Loss Reduction        = %.2f %%\n', ...
    TwoBest.LossReduction_percent);
fprintf('Voltage Deviation     = %.6f p.u.-h\n', ...
    TwoBest.VoltageDeviation_pu_h);
fprintf('Worst Minimum Voltage = %.6f p.u. at %02d:00\n', ...
    TwoBest.WorstMinimumVoltage_pu, ...
    TwoBest.HourWorstVoltage);
fprintf('Under-V Bus-Hours     = %.0f\n', ...
    TwoBest.UnderVoltageBusHours);
fprintf('Reactive Loss         = %.6f MVArh\n', ...
    TwoBest.DailyReactiveLoss_MVArh);

if HasBranchRatings
    fprintf('Maximum Branch Loading= %.2f %%\n', ...
        TwoBest.MaxBranchLoading_percent);
else
    fprintf('Maximum Branch Loading= N/A (RATE_A = 0)\n');
    fprintf('Maximum Branch MVA    = %.6f MVA\n', ...
        TwoBest.MaxBranchApparentPower_MVA);
end

fprintf('============================================================\n');


%% ============================================================
% 10. FINAL COMPARISON: 0 DG vs 1 DG vs 2 DGs
%% ============================================================

CaseName = { ...
    'No DG'; ...
    sprintf('1 DG: Bus %d, %.3f MW',OneBus,OneP_MW); ...
    sprintf('2 DGs: B%d %.3f MW + B%d %.3f MW', ...
        TwoBus1,TwoP1_MW,TwoBus2,TwoP2_MW)};

NumberOfDGs = [0;1;2];

TotalDGCapacity_MW = [ ...
    0; ...
    OneP_MW; ...
    TwoP1_MW+TwoP2_MW];

DailyActiveLoss_MWh = [ ...
    Base.DailyActiveLoss_MWh; ...
    One24.DailyActiveLoss_MWh; ...
    Two24.DailyActiveLoss_MWh];

LossReduction_percent = [ ...
    0; ...
    100*(Base.DailyActiveLoss_MWh-One24.DailyActiveLoss_MWh)/ ...
        Base.DailyActiveLoss_MWh; ...
    100*(Base.DailyActiveLoss_MWh-Two24.DailyActiveLoss_MWh)/ ...
        Base.DailyActiveLoss_MWh];

VoltageDeviation_pu_h = [ ...
    Base.VoltageDeviation_pu_h; ...
    One24.VoltageDeviation_pu_h; ...
    Two24.VoltageDeviation_pu_h];

WorstMinimumVoltage_pu = [ ...
    Base.WorstMinimumVoltage_pu; ...
    One24.WorstMinimumVoltage_pu; ...
    Two24.WorstMinimumVoltage_pu];

UnderVoltageBusHours = [ ...
    Base.UnderVoltageBusHours; ...
    One24.UnderVoltageBusHours; ...
    Two24.UnderVoltageBusHours];

DailyReactiveLoss_MVArh = [ ...
    Base.DailyReactiveLoss_MVArh; ...
    One24.DailyReactiveLoss_MVArh; ...
    Two24.DailyReactiveLoss_MVArh];

MaxBranchApparentPower_MVA = [ ...
    Base.MaxBranchApparentPower_MVA; ...
    One24.MaxBranchApparentPower_MVA; ...
    Two24.MaxBranchApparentPower_MVA];

MaxBranchLoading_percent = [ ...
    Base.MaxBranchLoading_percent; ...
    One24.MaxBranchLoading_percent; ...
    Two24.MaxBranchLoading_percent];

VoltageFeasible24h = [ ...
    Base.VoltageFeasible24h; ...
    One24.VoltageFeasible24h; ...
    Two24.VoltageFeasible24h];

ComparisonTable = table( ...
    CaseName, ...
    NumberOfDGs, ...
    TotalDGCapacity_MW, ...
    DailyActiveLoss_MWh, ...
    LossReduction_percent, ...
    VoltageDeviation_pu_h, ...
    WorstMinimumVoltage_pu, ...
    UnderVoltageBusHours, ...
    DailyReactiveLoss_MVArh, ...
    MaxBranchApparentPower_MVA, ...
    MaxBranchLoading_percent, ...
    VoltageFeasible24h);


fprintf('\n');
fprintf('============================================================\n');
fprintf('FINAL COMPARISON: NO DG vs ONE DG vs TWO DGs\n');
fprintf('============================================================\n');

disp(ComparisonTable);


%% ============================================================
% 11. HOURLY COMPARISON TABLE
%% ============================================================

HourlyComparison = table( ...
    Hour, ...
    P24_kW, ...
    LoadMultiplier, ...
    Base.Ploss_hourly, ...
    One24.Ploss_hourly, ...
    Two24.Ploss_hourly, ...
    Base.Vmin_hourly, ...
    One24.Vmin_hourly, ...
    Two24.Vmin_hourly, ...
    Base.Qloss_hourly, ...
    One24.Qloss_hourly, ...
    Two24.Qloss_hourly, ...
    'VariableNames',{ ...
    'Hour', ...
    'SystemLoad_kW', ...
    'LoadMultiplier', ...
    'NoDG_ActiveLoss_MW', ...
    'OneDG_ActiveLoss_MW', ...
    'TwoDG_ActiveLoss_MW', ...
    'NoDG_MinVoltage_pu', ...
    'OneDG_MinVoltage_pu', ...
    'TwoDG_MinVoltage_pu', ...
    'NoDG_ReactiveLoss_MVAr', ...
    'OneDG_ReactiveLoss_MVAr', ...
    'TwoDG_ReactiveLoss_MVAr'});


%% ============================================================
% 12. FIGURE 1 - DAILY ACTIVE LOSS COMPARISON
%% ============================================================

figure('Name','Active Loss Comparison','NumberTitle','off');

bar( ...
    0:2, ...
    DailyActiveLoss_MWh);

grid on;

xticks(0:2);
xticklabels({'No DG','1 DG','2 DGs'});

ylabel('24-h Active Loss Energy (MWh)');
title('24-Hour Active Loss Comparison');


%% ============================================================
% 13. FIGURE 2 - HOURLY ACTIVE LOSS COMPARISON
%% ============================================================

figure('Name','Hourly Active Loss Comparison','NumberTitle','off');

plot(Hour,Base.Ploss_hourly,'--o','LineWidth',1.4);
hold on;
plot(Hour,One24.Ploss_hourly,'-o','LineWidth',1.4);
plot(Hour,Two24.Ploss_hourly,'-s','LineWidth',1.4);

grid on;

xlabel('Hour');
ylabel('Active Power Loss (MW)');

title('Hourly Active Loss: No DG vs 1 DG vs 2 DGs');

legend( ...
    'No DG', ...
    sprintf('1 DG: B%d %.3f MW',OneBus,OneP_MW), ...
    sprintf('2 DGs: B%d %.3f + B%d %.3f MW', ...
        TwoBus1,TwoP1_MW,TwoBus2,TwoP2_MW), ...
    'Location','best');

xticks(0:23);


%% ============================================================
% 14. FIGURE 3 - MINIMUM VOLTAGE COMPARISON
%% ============================================================

figure('Name','Minimum Voltage Comparison','NumberTitle','off');

plot(Hour,Base.Vmin_hourly,'--o','LineWidth',1.4);
hold on;
plot(Hour,One24.Vmin_hourly,'-o','LineWidth',1.4);
plot(Hour,Two24.Vmin_hourly,'-s','LineWidth',1.4);

yline(VLOW,'r--','0.95 p.u.');
yline(VHIGH,'r--','1.05 p.u.');

grid on;

xlabel('Hour');
ylabel('Minimum Bus Voltage (p.u.)');

title('24-Hour Minimum Voltage Comparison');

legend( ...
    'No DG', ...
    '1 DG', ...
    '2 DGs', ...
    '0.95 p.u.', ...
    '1.05 p.u.', ...
    'Location','best');

xticks(0:23);


%% ============================================================
% 15. FIGURE 4 - VOLTAGE-DEVIATION COMPARISON
%% ============================================================

figure('Name','Voltage Deviation Comparison','NumberTitle','off');

bar( ...
    0:2, ...
    VoltageDeviation_pu_h);

grid on;

xticks(0:2);
xticklabels({'No DG','1 DG','2 DGs'});

ylabel('Voltage Deviation (p.u.-h)');
title('24-Hour Voltage Deviation Comparison');


%% ============================================================
% 16. FIGURE 5 - REACTIVE LOSS COMPARISON
%% ============================================================

figure('Name','Reactive Loss Comparison','NumberTitle','off');

bar( ...
    0:2, ...
    DailyReactiveLoss_MVArh);

grid on;

xticks(0:2);
xticklabels({'No DG','1 DG','2 DGs'});

ylabel('24-h Reactive Loss Energy (MVArh)');
title('24-Hour Reactive Loss Comparison');


%% ============================================================
% 17. 3D VOLTAGE SURFACE - NO DG
%% ============================================================

[HourGrid,BusGrid] = meshgrid(Hour,BusNumbers);

figure('Name','3D Voltage - No DG','NumberTitle','off');

surf( ...
    HourGrid, ...
    BusGrid, ...
    Base.VoltageProfiles, ...
    Base.VoltageProfiles, ...
    'EdgeColor','none');

shading interp;
colorbar;
grid on;

xlabel('Hour');
ylabel('Bus Number');
zlabel('Voltage Magnitude (p.u.)');

title('3D Voltage Profile - No DG');

view(45,30);

xlim([0 23]);
ylim([1 33]);


%% ============================================================
% 18. 3D VOLTAGE SURFACE - ONE DG
%% ============================================================

figure('Name','3D Voltage - One DG','NumberTitle','off');

surf( ...
    HourGrid, ...
    BusGrid, ...
    One24.VoltageProfiles, ...
    One24.VoltageProfiles, ...
    'EdgeColor','none');

hold on;

surf( ...
    HourGrid, ...
    BusGrid, ...
    VLOW*ones(size(One24.VoltageProfiles)), ...
    'FaceAlpha',0.12, ...
    'EdgeColor','none');

shading interp;
colorbar;
grid on;

xlabel('Hour');
ylabel('Bus Number');
zlabel('Voltage Magnitude (p.u.)');

title(sprintf( ...
    '3D Voltage Profile - 1 DG: %.3f MW at Bus %d', ...
    OneP_MW,OneBus));

view(45,30);

xlim([0 23]);
ylim([1 33]);


%% ============================================================
% 19. 3D VOLTAGE SURFACE - TWO DGs
%% ============================================================

figure('Name','3D Voltage - Two DGs','NumberTitle','off');

surf( ...
    HourGrid, ...
    BusGrid, ...
    Two24.VoltageProfiles, ...
    Two24.VoltageProfiles, ...
    'EdgeColor','none');

hold on;

surf( ...
    HourGrid, ...
    BusGrid, ...
    VLOW*ones(size(Two24.VoltageProfiles)), ...
    'FaceAlpha',0.12, ...
    'EdgeColor','none');

shading interp;
colorbar;
grid on;

xlabel('Hour');
ylabel('Bus Number');
zlabel('Voltage Magnitude (p.u.)');

title(sprintf( ...
    '3D Voltage Profile - 2 DGs: B%d %.3f MW + B%d %.3f MW', ...
    TwoBus1,TwoP1_MW,TwoBus2,TwoP2_MW));

view(45,30);

xlim([0 23]);
ylim([1 33]);



%% ============================================================
% 20. REQUESTED COMPARISON GRAPH 1
%
% VOLTAGE PROFILE COMPARISON
%
% Y-axis: Bus voltage magnitude (p.u.)
% X-axis: Bus number
%
% Curves:
%   1. No DG
%   2. One DG at the optimized one-DG size
%   3. Two DGs at the optimized two-DG sizes
%
% The comparison is made at the worst-load hour.
%% ============================================================

% Use the hour at which the base case has its lowest voltage.
ComparisonHour = Base.HourWorstVoltage;

% Locate that hour in the Hour vector.
ComparisonHourIndex = find(Hour == ComparisonHour,1);

if isempty(ComparisonHourIndex)
    error('Comparison hour was not found in the Hour vector.');
end

% Extract voltage profiles at the comparison hour.
BaseVoltage_Profile = ...
    Base.VoltageProfiles(:,ComparisonHourIndex);

OneDGVoltage_Profile = ...
    One24.VoltageProfiles(:,ComparisonHourIndex);

TwoDGVoltage_Profile = ...
    Two24.VoltageProfiles(:,ComparisonHourIndex);


figure( ...
    'Name','Voltage Profile Logic Optimization Comparison', ...
    'NumberTitle','off', ...
    'Color','w');

plot( ...
    BusNumbers, ...
    BaseVoltage_Profile, ...
    'k--o', ...
    'LineWidth',1.8, ...
    'MarkerSize',4);

hold on;

plot( ...
    BusNumbers, ...
    OneDGVoltage_Profile, ...
    'b-s', ...
    'LineWidth',1.8, ...
    'MarkerSize',4);

plot( ...
    BusNumbers, ...
    TwoDGVoltage_Profile, ...
    'r-d', ...
    'LineWidth',1.8, ...
    'MarkerSize',4);

% Voltage constraints
yline( ...
    VLOW, ...
    'm--', ...
    '0.95 p.u. Lower Limit', ...
    'LineWidth',1.4);

yline( ...
    VHIGH, ...
    'm--', ...
    '1.05 p.u. Upper Limit', ...
    'LineWidth',1.4);

grid on;
box on;

xlabel('Bus Number');
ylabel('Voltage Magnitude (p.u.)');

title(sprintf( ...
    'Voltage Profile Comparison at %02d:00', ...
    ComparisonHour));

legend( ...
    'No DG', ...
    sprintf('1 DG: Bus %d, %.3f MW', ...
        OneBus,OneP_MW), ...
    sprintf('2 DGs: Bus %d, %.3f MW + Bus %d, %.3f MW', ...
        TwoBus1,TwoP1_MW,TwoBus2,TwoP2_MW), ...
    '0.95 p.u. Limit', ...
    '1.05 p.u. Limit', ...
    'Location','best');

xlim([min(BusNumbers) max(BusNumbers)]);
ylim([0.89 1.055]);

xticks(BusNumbers);

hold off;


%% ============================================================
% 21. REQUESTED COMPARISON GRAPH 2
%
% CONVERGENCE / FITNESS COMPARISON
%
% X-axis: Iteration number
% Y-axis: Fitness
%
% Fitness definition:
%   F = 24-hour active-loss energy [MWh]
%
% Lower fitness is better.
%
% Important:
% The original script does not currently store the complete
% iteration history of the three optimization cases.
%
% Therefore, this graph uses the available optimization information:
%   No DG   -> one fixed base-case fitness value
%   One DG  -> cumulative best feasible fitness from OneRanking
%   Two DGs -> cumulative best feasible fitness from TwoRanking
%
% This creates a valid optimization-progress comparison without
% inventing uncalculated values.
%% ============================================================


%% ACTUAL CONVERGENCE GRAPH newest added code #3

figure( ...
    'Name','Actual Optimization Convergence Comparison', ...
    'NumberTitle','off', ...
    'Color','w');

plot( ...
    OneIterationHistory, ...
    OneFitnessHistory, ...
    'b-', ...
    'LineWidth',1.8);

hold on;

plot( ...
    TwoIterationHistory, ...
    TwoFitnessHistory, ...
    'r-', ...
    'LineWidth',1.8);

yline( ...
    Base.DailyActiveLoss_MWh, ...
    'k--', ...
    'No DG Fitness', ...
    'LineWidth',1.5);

grid on;
box on;

xlabel('Iteration Number');
ylabel('Fitness = 24-h Active Loss Energy (MWh)');

title('Actual Optimization Convergence');

legend( ...
    'One-DG optimization', ...
    'Two-DG optimization', ...
    'No DG reference', ...
    'Location','best');

hold off;

%% ============================================================
% 22. DISPLAY GRAPH VALUES
%% ============================================================

fprintf('\n============================================================\n');
fprintf('REQUESTED COMPARISON GRAPH DATA\n');
fprintf('============================================================\n');

fprintf('Voltage comparison hour = %02d:00\n',ComparisonHour);

fprintf('\nVoltage profile values at %02d:00:\n',ComparisonHour);

VoltageComparisonTable = table( ...
    BusNumbers, ...
    BaseVoltage_Profile, ...
    OneDGVoltage_Profile, ...
    TwoDGVoltage_Profile, ...
    'VariableNames',{ ...
    'Bus', ...
    'NoDG_Voltage_pu', ...
    'OneDG_Voltage_pu', ...
    'TwoDG_Voltage_pu'});

disp(VoltageComparisonTable);


fprintf('\nConvergence fitness values:\n');

ConvergenceTable = table( ...
    OneIterationHistory, ...
    OneFitnessHistory, ...
    'VariableNames',{ ...
    'OneDG_Iteration', ...
    'OneDG_BestFitness_MWh'});

disp(ConvergenceTable);

fprintf('============================================================\n');


%% ============================================================
% 20. EXCEL OUTPUT
%% ============================================================

UserFolder = getenv('USERPROFILE');

OutputFolder = fullfile( ...
    UserFolder, ...
    'Documents', ...
    'IEEE33_DG_Results');

if ~exist(OutputFolder,'dir')
    mkdir(OutputFolder);
end

TimeStamp = datestr(now,'yyyymmdd_HHMMSS');

OutputFile = fullfile( ...
    OutputFolder, ...
    ['DG_0vs1vs2_24h_' TimeStamp '.xlsx']);


%% ============================================================
% 23. EXPORT REQUESTED GRAPH DATA TO EXCEL
%% ============================================================

writetable(VoltageComparisonTable, ...
    OutputFile, ...
    'Sheet','Voltage_Profile_Comparison');

ConvergenceLength = max( ...
    length(OneIterationHistory), ...
    length(TwoIterationHistory));

OneIterationExport = NaN(ConvergenceLength,1);
OneFitnessExport = NaN(ConvergenceLength,1);

TwoIterationExport = NaN(ConvergenceLength,1);
TwoFitnessExport = NaN(ConvergenceLength,1);

OneIterationExport(1:length(OneIterationHistory)) = ...
    OneIterationHistory;

OneFitnessExport(1:length(OneFitnessHistory)) = ...
    OneFitnessHistory;

TwoIterationExport(1:length(TwoIterationHistory)) = ...
    TwoIterationHistory;

TwoFitnessExport(1:length(TwoFitnessHistory)) = ...
    TwoFitnessHistory;

ConvergenceExportTable = table( ...
    OneIterationExport, ...
    OneFitnessExport, ...
    TwoIterationExport, ...
    TwoFitnessExport, ...
    'VariableNames',{ ...
    'OneDG_Iteration', ...
    'OneDG_BestFitness_MWh', ...
    'TwoDG_Iteration', ...
    'TwoDG_BestFitness_MWh'});

writetable(ConvergenceExportTable, ...
    OutputFile, ...
    'Sheet','Optimization_Convergence');

fprintf('\nRequested graph data exported to:\n%s\n',OutputFile);


%% README

Parameter = { ...
    'Network'; ...
    'Load profile source'; ...
    'Time horizon'; ...
    'Time step'; ...
    'Voltage hard constraint'; ...
    'DG power factor'; ...
    'One-DG coarse step'; ...
    'One-DG fine step'; ...
    'Two-DG all-pair screening'; ...
    'Two-DG coordinate step'; ...
    'Two-DG final 2-D fine step'; ...
    'Primary objective'; ...
    'Secondary criterion 1'; ...
    'Secondary criterion 2'; ...
    'Secondary criterion 3'; ...
    'Secondary criterion 4'; ...
    'Branch thermal loading'};

Value = { ...
    'case33mg'; ...
    'Sustainability 2020, 12, 6154, Table A1'; ...
    '24 hours'; ...
    '1 hour'; ...
    '0.95 <= V <= 1.05 p.u. at every bus and hour'; ...
    sprintf('%.2f',DG_PF); ...
    sprintf('%.3f MW',One_CoarseStep_MW); ...
    sprintf('%.3f MW',One_FineStep_MW); ...
    sprintf('All %d bus pairs',nPairs); ...
    sprintf('%.3f MW',CoordStep_MW); ...
    sprintf('%.3f MW',Fine2D_Step_MW); ...
    'Minimum 24-h active-loss energy'; ...
    'Minimum time-weighted voltage deviation'; ...
    'Higher worst minimum voltage'; ...
    'Minimum under-voltage bus-hours'; ...
    'Minimum 24-h reactive-loss energy'; ...
    'No overload if RATE_A > 0'};

MethodologyTable = table(Parameter,Value);


%% Voltage matrices

BaseVoltageTable = ...
    voltage_matrix_table(BusNumbers,Hour,Base.VoltageProfiles);

OneVoltageTable = ...
    voltage_matrix_table(BusNumbers,Hour,One24.VoltageProfiles);

TwoVoltageTable = ...
    voltage_matrix_table(BusNumbers,Hour,Two24.VoltageProfiles);


%% Write sheets

writetable(MethodologyTable,OutputFile,'Sheet','README');

writetable(LoadProfileTable,OutputFile,'Sheet','Load_Profile');

writetable(ComparisonTable,OutputFile,'Sheet','Comparison_0_1_2');

writetable(HourlyComparison,OutputFile,'Sheet','Hourly_Comparison');

writetable(OneRanking,OutputFile,'Sheet','OneDG_BestPerBus');

writetable(OneBest,OutputFile,'Sheet','OneDG_GlobalBest');

writetable(PairScreen,OutputFile,'Sheet','TwoDG_AllPairs_Screen');

writetable(PairCoord,OutputFile,'Sheet','TwoDG_Coord_Refine');

writetable(PairFine,OutputFile,'Sheet','TwoDG_Fine');

writetable(TwoRanking,OutputFile,'Sheet','TwoDG_FinalRanking');

writetable(TwoBest,OutputFile,'Sheet','TwoDG_GlobalBest');

writetable(BaseVoltageTable,OutputFile,'Sheet','Voltages_NoDG');

writetable(OneVoltageTable,OutputFile,'Sheet','Voltages_1DG');

writetable(TwoVoltageTable,OutputFile,'Sheet','Voltages_2DG');


fprintf('\n');
fprintf('============================================================\n');
fprintf('DONE\n');
fprintf('============================================================\n');
fprintf('Excel saved to:\n%s\n',OutputFile);
fprintf('============================================================\n');


%% ============================================================
% LOCAL FUNCTION 1
% EVALUATE 0, 1, OR 2 DGs OVER 24 HOURS
%% ============================================================

function R = evaluate_multi_dg_24h( ...
    mpc0,dgBuses,Pdgs,Qdgs, ...
    Pbase,Qbase,LoadMultiplier,Hour,dt_h, ...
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

dgBuses = dgBuses(:)';
Pdgs = Pdgs(:)';
Qdgs = Qdgs(:)';

if ~isempty(dgBuses)

    if length(dgBuses) ~= length(Pdgs) || ...
       length(dgBuses) ~= length(Qdgs)

        error('DG buses, P values and Q values must have equal lengths.');

    end

end


for kk = 1:length(HourOrder)

    h = HourOrder(kk);

    mpc = mpc0;

    %% Hourly load
    mpc.bus(:,PD) = ...
        Pbase*LoadMultiplier(h);

    mpc.bus(:,QD) = ...
        Qbase*LoadMultiplier(h);


    %% Add DGs as negative loads
    for g = 1:length(dgBuses)

        row = find( ...
            mpc.bus(:,BUS_I)==dgBuses(g), ...
            1);

        if isempty(row)
            error('DG Bus %d not found.',dgBuses(g));
        end

        mpc.bus(row,PD) = ...
            mpc.bus(row,PD)-Pdgs(g);

        mpc.bus(row,QD) = ...
            mpc.bus(row,QD)-Qdgs(g);

    end


    %% Power flow
    res = runpf(mpc,mpopt);

    if ~res.success

        R.Converged = false;
        R.VoltageFeasible24h = false;
        R.RejectedAtHour = Hour(h);

        return;

    end


    %% Voltage
    V = res.bus(:,VM);

    VoltageProfiles(:,h) = V;

    [Vmin(h),idx] = min(V);

    VminBus(h) = ...
        res.bus(idx,BUS_I);

    Vmax(h) = max(V);

    VD(h) = ...
        sum(abs(1-V));

    UVcount(h) = ...
        sum(V < VLOW-VTOL);

    OVcount(h) = ...
        sum(V > VHIGH+VTOL);


    %% HARD voltage rejection
    if EnforceVoltage && ...
       (any(V < VLOW-VTOL) || any(V > VHIGH+VTOL))

        R.VoltageFeasible24h = false;
        R.RejectedAtHour = Hour(h);

        return;

    end


    %% Branches
    active = find( ...
        res.branch(:,BR_STATUS)==1);


    %% Losses
    Ploss(h) = ...
        sum( ...
        res.branch(active,PF) + ...
        res.branch(active,PT));

    Qloss(h) = ...
        sum( ...
        res.branch(active,QF) + ...
        res.branch(active,QT));


    %% Apparent branch power
    Sf = sqrt( ...
        res.branch(active,PF).^2 + ...
        res.branch(active,QF).^2);

    St = sqrt( ...
        res.branch(active,PT).^2 + ...
        res.branch(active,QT).^2);

    Smax = max(Sf,St);

    MaxBranchMVA_hour(h) = ...
        max(Smax);


    %% Branch loading if RATE_A exists
    RateA = res.branch(active,RATE_A);

    validRating = RateA > 0;

    if any(validRating)

        loading = ...
            100*Smax(validRating)./RateA(validRating);

        MaxBranchLoading_hour(h) = ...
            max(loading);

    end

end


%% Complete feasibility
R.VoltageFeasible24h = ...
    all(Vmin >= VLOW-VTOL) && ...
    all(Vmax <= VHIGH+VTOL);


%% Time-weighted metrics
R.DailyActiveLoss_MWh = ...
    sum(Ploss.*dt_h);

R.DailyReactiveLoss_MVArh = ...
    sum(Qloss.*dt_h);

R.VoltageDeviation_pu_h = ...
    sum(VD.*dt_h);

R.UnderVoltageBusHours = ...
    sum(UVcount.*dt_h);

R.OverVoltageBusHours = ...
    sum(OVcount.*dt_h);


%% Worst / best voltage
[R.WorstMinimumVoltage_pu,idx] = ...
    min(Vmin);

R.HourWorstVoltage = ...
    Hour(idx);

[R.BestMinimumVoltage_pu,idx] = ...
    max(Vmin);

R.HourBestVoltage = ...
    Hour(idx);


%% Minimum / maximum hourly active loss
[R.MinimumHourlyLoss_MW,idx] = ...
    min(Ploss);

R.HourMinimumLoss = ...
    Hour(idx);

[R.MaximumHourlyLoss_MW,idx] = ...
    max(Ploss);

R.HourMaximumLoss = ...
    Hour(idx);


%% Branch metrics
R.MaxBranchApparentPower_MVA = ...
    max(MaxBranchMVA_hour);

if all(isnan(MaxBranchLoading_hour))

    R.MaxBranchLoading_percent = NaN;

else

    R.MaxBranchLoading_percent = ...
        max(MaxBranchLoading_hour,[],'omitnan');

end


%% Hourly outputs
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


%% ============================================================
% LOCAL FUNCTION 2
% ACCEPTANCE GATE
%% ============================================================

function ok = solution_accepted(R,HasBranchRatings)

ok = ...
    R.Converged && ...
    R.VoltageFeasible24h;

if ok && HasBranchRatings

    ok = ...
        ~isnan(R.MaxBranchLoading_percent) && ...
        R.MaxBranchLoading_percent <= 100+1e-6;

end

end


%% ============================================================
% LOCAL FUNCTION 3
% DG Q FROM POWER FACTOR
%% ============================================================

function Qdg = dg_q_from_pf(Pdg,PF)

if abs(PF-1) < 1e-12

    Qdg = 0;

else

    Qdg = ...
        Pdg*tan(acos(PF));

end

end


%% ============================================================
% LOCAL FUNCTION 4
% ONE-DG RESULT ROW
%% ============================================================

function T = one_result_row( ...
    dgBus,Pdg,R,BaseDailyLoss_MWh)

LossReduction = ...
    100*(BaseDailyLoss_MWh-R.DailyActiveLoss_MWh)/ ...
    BaseDailyLoss_MWh;

T = table( ...
    dgBus, ...
    Pdg, ...
    R.DailyActiveLoss_MWh, ...
    LossReduction, ...
    R.DailyReactiveLoss_MVArh, ...
    R.VoltageDeviation_pu_h, ...
    R.WorstMinimumVoltage_pu, ...
    R.HourWorstVoltage, ...
    R.BestMinimumVoltage_pu, ...
    R.HourBestVoltage, ...
    R.MinimumHourlyLoss_MW, ...
    R.HourMinimumLoss, ...
    R.MaximumHourlyLoss_MW, ...
    R.HourMaximumLoss, ...
    R.UnderVoltageBusHours, ...
    R.OverVoltageBusHours, ...
    R.MaxBranchApparentPower_MVA, ...
    R.MaxBranchLoading_percent, ...
    true, ...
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


%% ============================================================
% LOCAL FUNCTION 5
% TWO-DG RESULT ROW
%% ============================================================

function T = two_result_row( ...
    bus1,bus2,P1,P2,R,BaseDailyLoss_MWh)

LossReduction = ...
    100*(BaseDailyLoss_MWh-R.DailyActiveLoss_MWh)/ ...
    BaseDailyLoss_MWh;

T = table( ...
    bus1, ...
    bus2, ...
    P1, ...
    P2, ...
    P1+P2, ...
    R.DailyActiveLoss_MWh, ...
    LossReduction, ...
    R.DailyReactiveLoss_MVArh, ...
    R.VoltageDeviation_pu_h, ...
    R.WorstMinimumVoltage_pu, ...
    R.HourWorstVoltage, ...
    R.BestMinimumVoltage_pu, ...
    R.HourBestVoltage, ...
    R.MinimumHourlyLoss_MW, ...
    R.HourMinimumLoss, ...
    R.MaximumHourlyLoss_MW, ...
    R.HourMaximumLoss, ...
    R.UnderVoltageBusHours, ...
    R.OverVoltageBusHours, ...
    R.MaxBranchApparentPower_MVA, ...
    R.MaxBranchLoading_percent, ...
    true, ...
    'VariableNames',{ ...
    'DG1_Bus', ...
    'DG2_Bus', ...
    'DG1_Size_MW', ...
    'DG2_Size_MW', ...
    'Total_DG_MW', ...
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


%% ============================================================
% LOCAL FUNCTION 6
% EMPTY ONE-DG TABLE
%% ============================================================

function T = empty_one_result_table()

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


%% ============================================================
% LOCAL FUNCTION 7
% EMPTY TWO-DG TABLE
%% ============================================================

function T = empty_two_result_table()

T = table( ...
    zeros(0,1),zeros(0,1),zeros(0,1),zeros(0,1), ...
    zeros(0,1),zeros(0,1),zeros(0,1),zeros(0,1), ...
    zeros(0,1),zeros(0,1),zeros(0,1),zeros(0,1), ...
    zeros(0,1),zeros(0,1),zeros(0,1),zeros(0,1), ...
    zeros(0,1),zeros(0,1),zeros(0,1),zeros(0,1), ...
    zeros(0,1),false(0,1), ...
    'VariableNames',{ ...
    'DG1_Bus', ...
    'DG2_Bus', ...
    'DG1_Size_MW', ...
    'DG2_Size_MW', ...
    'Total_DG_MW', ...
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


%% ============================================================
% LOCAL FUNCTION 8
% RANK ONE-DG FEASIBLE CASES
%% ============================================================

function T = rank_one_table(T)

T = sortrows( ...
    T, ...
    { ...
    'DailyActiveLoss_MWh', ...
    'VoltageDeviation_pu_h', ...
    'WorstMinimumVoltage_pu', ...
    'UnderVoltageBusHours', ...
    'DailyReactiveLoss_MVArh' ...
    }, ...
    { ...
    'ascend', ...
    'ascend', ...
    'descend', ...
    'ascend', ...
    'ascend' ...
    });

end


%% ============================================================
% LOCAL FUNCTION 9
% RANK TWO-DG FEASIBLE CASES
%% ============================================================

function T = rank_two_table(T)

T = sortrows( ...
    T, ...
    { ...
    'DailyActiveLoss_MWh', ...
    'VoltageDeviation_pu_h', ...
    'WorstMinimumVoltage_pu', ...
    'UnderVoltageBusHours', ...
    'DailyReactiveLoss_MVArh' ...
    }, ...
    { ...
    'ascend', ...
    'ascend', ...
    'descend', ...
    'ascend', ...
    'ascend' ...
    });

end


%% ============================================================
% LOCAL FUNCTION 10
% VOLTAGE MATRIX -> TABLE
%% ============================================================

function T = voltage_matrix_table(BusNumbers, Hour, V)
T = array2table(V, 'VariableNames', compose('Hour_%02d', reshape(Hour, 1, [])));
T.Bus = BusNumbers;
T = movevars(T, 'Bus', 'Before', 1);
end