function Profiles = Saudi_IEEE33_LoadProfiles(mpc0)

% SAUDI_IEEE33_LOADPROFILES
% Four normalized 24-hour Saudi load scenarios.
% SAUDI_IEEE33_LOADPROFILES  Four normalized 24-hour Saudi load scenarios.
%
%   Profiles = Saudi_IEEE33_LoadProfiles(mpc0)
%
%   Builds hourly load MULTIPLIERS from the Saudi national typical daily load
%   curves and returns them to Saudi_IEEE33_Main.m, which passes the same
%   Profiles structure to Saudi_IEEE33_Optimization.m.
%
%   The national GW values are used ONLY to obtain the SHAPE of the curves.
%   They are never applied to the IEEE 33-bus feeder. The original IEEE 33-bus
%   load distribution is kept: for hour h of a scenario,
%       Pd_hour = mpc0.bus(:,PD) * Multipliers(h,s)      (PD = column 3)
%       Qd_hour = mpc0.bus(:,QD) * Multipliers(h,s)      (QD = column 4)
%   mpc0 is only read (never modified) to report the nominal feeder demand.
%
% -------------------------------------------------------------------------
% SOURCE (digitized data)
%   Saudi Electricity Regulatory Authority (SERA), "Annual Statistical Booklet
%   for Electricity 2024", Chapter Two "Peak Load", National Grid SA:
%     - "Typical Daily Load Curve - Summer Season"  printed page 47 (PDF page 47)
%     - "Typical Daily Load Curve - Winter Season"  printed page 48 (PDF page 48)
%     Each chart has two series: Weekdays and weekend, hours 1:00 ... 0:00.
%   File used: "SERA statistical 2024.pdf". Context only (not used as input):
%     peak load 74,771 MW on 20-Aug-2024 at 15:00, printed page 35.
%
% DIGITIZATION METHOD AND ASSUMPTIONS
%   D1. The booklet publishes the curves only as vector charts (no data table).
%       The line coordinates were read from the PDF page content and converted
%       to GW with the chart grid lines (summer axis 45-70 GW, winter axis
%       20-40 GW), then linearly interpolated to 24 hourly values (hour k =
%       time label k:00, hour 24 = 0:00). Estimated accuracy: about +/-0.3 GW.
%   D2. Series identification follows the legend position/colour in the PDF:
%       blue line = Weekdays, orange line = weekend. Check against the printed
%       charts and swap the two columns of the weekday/weekend data below if a
%       different reading is preferred.
%   D3. Normalization: all four curves are divided by ONE common reference, the
%       highest hourly value of the four curves (summer weekend peak). Hence
%       the highest multiplier is 1.00 (= nominal case33bw load) and the
%       seasonal difference between summer and winter is preserved. A second
%       set normalized to each scenario's own peak is given in
%       Profiles.MultipliersOwnPeak (sensitivity use only).
%   D4. The national curve shape is assumed to represent the feeder shape, and
%       the same multiplier is applied to all buses and to P and Q (constant
%       power factor, original load distribution kept).
%   D5. Default scenario weights: 50 % summer / 50 % winter and 5/7 weekday,
%       2/7 weekend inside each season (Saudi weekend = Friday and Saturday).
%       These are assumptions, not published values.
% -------------------------------------------------------------------------

%% Input check (mpc0 is read only)

if nargin < 1 || ~isstruct(mpc0) || ~isfield(mpc0, 'bus') || size(mpc0.bus, 2) < 4
    error('Saudi_IEEE33_LoadProfiles:BadInput', 'Input must be a MATPOWER case struct with a bus matrix.');
end
PD = 3; QD = 4;                                     % MATPOWER bus columns
nominalPeakMW   = sum(mpc0.bus(:, PD));
nominalPeakMVAr = sum(mpc0.bus(:, QD));

%% Scenario definitions (order is the order used by the whole project)
scenarioNames = {'Summer Weekday'; 'Summer Weekend'; 'Winter Weekday'; 'Winter Weekend'};
scenarioIds   = {'SummerWeekday'; 'SummerWeekend'; 'WinterWeekday'; 'WinterWeekend'};
season        = {'Summer'; 'Summer'; 'Winter'; 'Winter'};
dayType       = {'Weekday'; 'Weekend'; 'Weekday'; 'Weekend'};
hours         = (1:24)';                            % hour k = time label k:00 (24 = 0:00)

%% Digitized Saudi national typical daily load curves [GW], 24 x 4
% Columns: SummerWeekday, SummerWeekend, WinterWeekday, WinterWeekend
nationalGW = [ ...
    61.2 60.6 34.7 33.6;   % 1:00
    60.7 60.4 33.8 32.9;   % 2:00
    60.2 60.5 32.9 32.4;   % 3:00
    59.7 60.2 32.2 31.6;   % 4:00
    58.8 59.9 31.6 30.9;   % 5:00
    57.7 58.6 31.4 30.8;   % 6:00
    55.9 57.5 32.2 31.4;   % 7:00
    56.3 57.6 31.3 30.0;   % 8:00
    58.4 59.2 31.7 30.1;   % 9:00
    60.6 60.9 32.7 31.2;   % 10:00
    62.7 62.6 33.7 32.3;   % 11:00
    64.4 64.2 34.5 33.5;   % 12:00
    65.3 64.4 35.0 34.2;   % 13:00
    66.6 66.0 35.7 34.4;   % 14:00
    67.0 68.0 35.8 34.7;   % 15:00
    67.2 68.7 36.0 35.1;   % 16:00
    66.6 68.3 36.4 35.4;   % 17:00
    65.4 66.7 36.0 35.2;   % 18:00
    63.7 65.2 37.6 36.7;   % 19:00
    64.1 65.5 37.4 36.7;   % 20:00
    64.0 65.3 37.0 36.4;   % 21:00
    62.7 64.1 36.5 36.0;   % 22:00
    61.8 63.4 36.1 35.6;   % 23:00
    61.5 63.3 35.5 35.1];  % 0:00

%% Normalization to load multipliers
referenceGW         = max(nationalGW(:));                    % common reference (D3)
multipliers         = nationalGW / referenceGW;              % 24 x 4, max = 1.00
multipliersOwnPeak  = nationalGW ./ max(nationalGW, [], 1);  % each scenario peak = 1.00

%% Default scenario weights (D5)
defaultWeights = 0.5 * [5/7, 2/7, 5/7, 2/7];
defaultWeights = defaultWeights / sum(defaultWeights);

%% Checks
assert(isequal(size(multipliers), [24 4]), 'Multipliers must be 24 x 4.');
assert(all(isfinite(multipliers(:))) && all(multipliers(:) > 0), 'Multipliers must be positive and finite.');
assert(abs(max(multipliers(:)) - 1) < 1e-12, 'Highest multiplier must equal 1.');

%% Output structure (fields used by Saudi_IEEE33_Main.m)
Profiles = struct();
Profiles.ScenarioNames   = scenarioNames;               % 4 x 1 cellstr
Profiles.ScenarioIds     = scenarioIds;                 % 4 x 1 cellstr
Profiles.Hours           = hours;                       % 24 x 1
Profiles.Multipliers     = multipliers;                 % 24 x 4, column k <-> ScenarioNames{k}
Profiles.DefaultWeights  = defaultWeights;              % 1 x 4
Profiles.Source          = ['SERA Annual Statistical Booklet for Electricity 2024, Chapter Two Peak Load, ' ...
    'Typical Daily Load Curve - Summer Season (p. 47) and Winter Season (p. 48); digitized from the ' ...
    'PDF vector charts (+/-0.3 GW); normalized to the highest of the four curves.'];

% Additional information (not required by the main script)
Profiles.MultipliersOwnPeak = multipliersOwnPeak;       % sensitivity: each scenario peak = 1.00
Profiles.NationalLoadGW     = nationalGW;               % digitized shape data only, never applied to the feeder
Profiles.ReferenceGW        = referenceGW;
Profiles.NominalPeakMW      = nominalPeakMW;            % case33bw nominal demand (multiplier 1.00)
Profiles.NominalPeakMVAr    = nominalPeakMVAr;
Profiles.FeederDemandMW     = nominalPeakMW   * multipliers;    % resulting feeder demand, 24 x 4
Profiles.FeederDemandMVAr   = nominalPeakMVAr * multipliers;
Profiles.Application        = 'Pd_hour = mpc0.bus(:,3)*Multipliers(hour,s); Qd_hour = mpc0.bus(:,4)*Multipliers(hour,s)';
Profiles.Assumptions        = { ...
    'D1 Curves digitized from vector charts of the SERA 2024 booklet (pp. 47-48), accuracy about +/-0.3 GW.', ...
    'D2 Blue series = Weekdays, orange series = weekend (legend order in the PDF).', ...
    'D3 One common normalization reference (highest of four curves) keeps the summer/winter ratio.', ...
    'D4 National shape represents the feeder; same multiplier for all buses, P and Q.', ...
    'D5 Weights: 50% summer / 50% winter, 5/7 weekday and 2/7 weekend within each season.'};

% Per-scenario struct array
for s = 1:4
    Profiles.Scenario(s).Name        = scenarioNames{s};
    Profiles.Scenario(s).Id          = scenarioIds{s};
    Profiles.Scenario(s).Season      = season{s};
    Profiles.Scenario(s).DayType     = dayType{s};
    Profiles.Scenario(s).NationalGW  = nationalGW(:, s);
    Profiles.Scenario(s).Multiplier  = multipliers(:, s);
    Profiles.Scenario(s).Weight      = defaultWeights(s);
end

% Tables
Profiles.Tables.Multipliers = array2table([hours, multipliers], 'VariableNames', [{'Hour'}, scenarioIds']);
Profiles.Tables.NationalGW  = array2table([hours, nationalGW],  'VariableNames', [{'Hour'}, scenarioIds']);
[peakGW, peakHour] = max(nationalGW, [], 1);
[minGW,  minHour]  = min(nationalGW, [], 1);
Profiles.Tables.Summary = table(scenarioNames, season, dayType, peakGW', peakHour', minGW', minHour', ...
    mean(nationalGW, 1)' ./ peakGW', max(multipliers, [], 1)', min(multipliers, [], 1)', defaultWeights', ...
    'VariableNames', {'Scenario', 'Season', 'DayType', 'NationalPeak_GW', 'PeakHour', 'NationalMin_GW', ...
    'MinHour', 'LoadFactor', 'MaxMultiplier', 'MinMultiplier', 'Weight'});
end