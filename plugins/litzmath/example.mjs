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

export const BLANK = Object.freeze({
  title: '',
  blocks: [{ origin: null, kind: 'calc', code: '' }],
});
