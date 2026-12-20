// 처음 쓰는 사람이 고쳐 볼 합성 예제: 한 바퀴 120 m를 세 번 달린 시간으로 속력을 구하고 기준과 견준다.
// 계산 표(글자 열·숫자 열·식 칸), 원소별 계산, 함수와 조건, 수식만 있는 판정 표를 함께 보인다.

export const EXAMPLE = Object.freeze({
  title: '구간 달리기 속력 판정',
  blocks: [
    { origin: null, kind: 'heading', level: 1, text: '입력' },
    { origin: null, kind: 'paragraph', text: '한 바퀴 120 m를 세 번 달린 시간이다. 표의 시간을 고치면 아래 속력과 판정이 바로 다시 나온다.' },
    { origin: null, kind: 'calc', code: '거리 := 120 m' },
    { origin: null, kind: 'table', code: '| 구간 | t [s] |\n| --- | --- |\n| 첫째 | 20 |\n| 둘째 | 24 |\n| 셋째 | = 0.5 min |' },
    { origin: null, kind: 'calc', code: 'v_기준 := 7 m/s' },
    { origin: null, kind: 'heading', level: 1, text: '속력' },
    { origin: null, kind: 'paragraph', text: '벡터끼리 원소마다 나누려면 vec( )로 감싼다.' },
    { origin: null, kind: 'calc', code: 'v := vec(거리 / t) = ? m/s\nv = ? km/h\nv_평균 := sum(v) / length(v) = ? m/s' },
    { origin: null, kind: 'heading', level: 1, text: '판정' },
    { origin: null, kind: 'calc', code: '판정(x) := if(x <= v_기준, "적합", "초과")' },
    { origin: null, kind: 'table', code: '| 항목 = 구간 | 속력 [m/s] = v | 기준 [m/s] = v_기준 | 결과 = 판정(v) |\n| --- | --- | --- | --- |' },
  ],
});

export const BLANK = Object.freeze({
  title: '',
  blocks: [{ origin: null, kind: 'calc', code: '' }],
});
