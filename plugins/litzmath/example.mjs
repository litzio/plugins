// 처음 쓰는 사람이 고쳐 볼 합성 예제: 전원 배선의 굵기마다 전압 강하를 구하고 허용값과 견준다.
// 입력값, 아래첨자, 분수, 온도, 계산 표(값 열·수식 열)와 판정을 한 장에서 보인다.

export const EXAMPLE = Object.freeze({
  title: '전원 배선의 전압 강하 검토',
  blocks: [
    { origin: null, kind: 'paragraph', text: '냉각 팬에 전원을 보내는 구리 전선의 굵기를 정한다. 전선이 가늘수록 저항이 커져 팬에 닿는 전압이 낮아지므로, 강하율이 허용값 안에 드는 가장 가는 전선을 고른다.' },
    { origin: null, kind: 'heading', level: 1, text: '입력 조건' },
    { origin: null, kind: 'calc', code: 'V_전원 := 24 V\nI := 3 A\n길이 := 8 m\n온도 := 60 °C\n허용 := 3 %' },
    { origin: null, kind: 'heading', level: 1, text: '전선의 비저항' },
    { origin: null, kind: 'paragraph', text: '구리의 비저항은 온도가 오르면 커진다. 20 °C의 값에 온도 계수를 곱해 실제 사용 온도의 값으로 고친다.' },
    { origin: null, kind: 'calc', code: 'ρ_20 := 0.01724 Ω*mm^2/m\nα := 0.00393 K^-1\nρ := ρ_20 * (1 + α * (온도 - 20 °C)) = ? Ω*mm^2/m' },
    { origin: null, kind: 'heading', level: 1, text: '굵기별 전압 강하' },
    { origin: null, kind: 'paragraph', text: '전류는 전선을 따라 갔다가 돌아오므로 길이를 두 배로 본다. 단면적을 고치거나 행을 더하면 판정까지 바로 다시 나온다.' },
    { origin: null, kind: 'table', code: '| 단면적 [mm^2] | R [mΩ] = 2 * ρ * 길이 / 단면적 | 강하 [V] = R * I | 강하율 [%] = 강하 / V_전원 | 판정 = if(강하율 <= 허용, "적합", "초과") |\n| --- | --- | --- | --- | --- |\n| 0.75 | | | | |\n| 1.25 | | | | |\n| 2 | | | | |\n| 3.5 | | | | |' },
    { origin: null, kind: 'heading', level: 1, text: '선정' },
    { origin: null, kind: 'paragraph', text: '셋째 전선(2 mm²)을 쓸 때 팬에 닿는 전압과 전선에서 열로 잃는 전력이다.' },
    { origin: null, kind: 'calc', code: 'V_팬 := V_전원 - 강하[3]\nP_손실 := I^2 * R[3]\n최종 := if(강하율[3] <= 허용, "적합", "초과")' },
  ],
});

const HEATSINK = Object.freeze({
  title: '방열판 선정',
  blocks: [
    { origin: null, kind: 'paragraph', text: '전력 소자의 접합 온도가 허용값을 넘지 않도록 방열판을 고른다. 열이 지나는 길의 열저항을 모두 더해 접합 온도를 구한다.' },
    { origin: null, kind: 'heading', level: 1, text: '입력 조건' },
    { origin: null, kind: 'calc', code: 'P := 12 W\nT_주위 := 40 °C\nT_허용 := 105 °C' },
    { origin: null, kind: 'heading', level: 1, text: '소자에서 방열판까지' },
    { origin: null, kind: 'paragraph', text: '접합에서 케이스까지, 케이스에서 방열판까지의 열저항이다.' },
    { origin: null, kind: 'calc', code: 'R_jc := 1.5 K/W\nR_ch := 0.5 K/W\nR_소자 := R_jc + R_ch' },
    { origin: null, kind: 'heading', level: 1, text: '방열판 비교' },
    { origin: null, kind: 'table', code: '| 방열판 | R_ha [K/W] | T_접합 [°C] = T_주위 + P * (R_소자 + R_ha) | 여유 [K] = T_허용 - T_접합 | 판정 = if(T_접합 <= T_허용, "적합", "초과") |\n| --- | --- | --- | --- | --- |\n| 소형 | 6.5 | | | |\n| 중형 | 4.2 | | | |\n| 대형 | 3.1 | | | |' },
    { origin: null, kind: 'heading', level: 1, text: '필요한 열저항' },
    { origin: null, kind: 'paragraph', text: '허용 온도를 꼭 채울 때 방열판이 가질 수 있는 가장 큰 열저항이다. 이보다 작은 것을 고른다.' },
    { origin: null, kind: 'calc', code: 'R_최대 := (T_허용 - T_주위) / P - R_소자 = ? K/W' },
  ],
});

const BEAM = Object.freeze({
  title: '단순보의 처짐',
  blocks: [
    { origin: null, kind: 'paragraph', text: '양 끝을 받친 강철 보의 가운데에 하중이 걸릴 때, 처짐이 길이의 1/300을 넘지 않는 두께를 찾는다.' },
    { origin: null, kind: 'heading', level: 1, text: '입력 조건' },
    { origin: null, kind: 'calc', code: 'F := 500 N\n길이 := 1.2 m\n폭 := 30 mm\nE := 205 GPa' },
    { origin: null, kind: 'heading', level: 1, text: '허용 처짐' },
    { origin: null, kind: 'calc', code: 'δ_허용 := 길이 / 300 = ? mm' },
    { origin: null, kind: 'heading', level: 1, text: '두께별 처짐' },
    { origin: null, kind: 'paragraph', text: '직사각형 단면의 단면 이차 모멘트를 구해 가운데 처짐을 계산한다.' },
    { origin: null, kind: 'table', code: '| 두께 [mm] | I_x [mm^4] = 폭 * 두께^3 / 12 | δ [mm] = F * 길이^3 / (48 * E * I_x) | 판정 = if(δ <= δ_허용, "적합", "초과") |\n| --- | --- | --- | --- |\n| 15 | | | |\n| 20 | | | |\n| 25 | | | |\n| 30 | | | |' },
    { origin: null, kind: 'heading', level: 1, text: '굽힘 응력' },
    { origin: null, kind: 'paragraph', text: '셋째 두께(25 mm)를 쓸 때 가운데 단면에 생기는 가장 큰 굽힘 응력이다.' },
    { origin: null, kind: 'calc', code: 'M := F * 길이 / 4 = ? N*m\nσ := M * (두께[3] / 2) / I_x[3] = ? MPa' },
  ],
});

// 진입 화면의 예제 카드. tex: 그 계산서의 중심이 되는 식
export const EXAMPLES = Object.freeze([
  { id: 'wire', sheet: EXAMPLE, note: '전선 굵기마다 강하율을 구해 고릅니다', tex: '\\Delta V = \\dfrac{2\\rho L}{S}\\, I' },
  { id: 'heatsink', sheet: HEATSINK, note: '접합 온도를 구해 방열판을 견줍니다', tex: 'T_j = T_a + P \\sum R_\\theta' },
  { id: 'beam', sheet: BEAM, note: '두께마다 처짐을 허용값과 견줍니다', tex: '\\delta = \\dfrac{F L^3}{48\\, E I}' },
]);

// 진입 화면에서 바로 끌어 보는 견본
export const SPECIMEN = Object.freeze(['V := 24 V', 'R := 8 Ω', 'I := V / R = ? A', 'P := V * I = ? W', '판정 := if(P <= 80 W, "적합", "초과")']);

export const BLANK = Object.freeze({
  title: '',
  blocks: [{ origin: null, kind: 'calc', code: '' }],
});
