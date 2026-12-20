// 처음 쓰는 사람이 고쳐 볼 합성 예제: 자전거 출퇴근 거리·소요 시간·속력.

export const EXAMPLE = Object.freeze({
  title: '자전거 출퇴근 속력',
  blocks: [
    { origin: null, kind: 'heading', level: 1, text: '거리와 소요 시간' },
    { origin: null, kind: 'paragraph', text: '집에서 회사까지 자전거로 간 거리와 걸린 시간이다. 값을 바꾸면 아래 계산이 바로 다시 나온다.' },
    { origin: null, kind: 'calc', code: '거리 := 12.6 km\n소요_시간 := 38 min' },
    { origin: null, kind: 'heading', level: 1, text: '평균 속력' },
    { origin: null, kind: 'calc', code: 'v_평균 := 거리 / 소요_시간 = ? km/h\nv_평균 = ? m/s' },
    { origin: null, kind: 'heading', level: 1, text: '신호 대기를 뺀 속력' },
    { origin: null, kind: 'paragraph', text: '신호를 기다린 시간은 전체 소요 시간에 대한 비율로 적는다.' },
    { origin: null, kind: 'calc', code: '대기_비율 := 15 %\n주행_시간 := 소요_시간 * (1 - 대기_비율) = ? min\nv_주행 := 거리 / 주행_시간 = ? km/h' },
  ],
});

export const BLANK = Object.freeze({
  title: '',
  blocks: [{ origin: null, kind: 'calc', code: '' }],
});
