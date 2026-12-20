---
title: 물탱크 채우기
owner: 시험용
---

# 탱크와 펌프

탱크 부피와 펌프 유량으로 채우는 시간을 구한다. **굵은 글씨**가 있는 문단은 이 화면에서 고치지 않는다.[^note]

![Reference](./reference.png)

```calc
부피 := 2.4 m^3
유량 := 40 L/min
시간 := 부피 / 유량 = ? min
```

:::{figure} ./pump.png
:name: fig-pump
:alt: 펌프 단면

펌프 단면
:::

| 항목 | 값 |
| --- | --- |
| 부피 | 2.4 m³ |
| 유량 | 40 L/min |

```python title="check.py"
print(2.4 / 0.04)
```

```calc title="여유"
여유 := 10 %
```

- 첫째 항목
- 둘째 항목

$$
t = \frac{V}{Q}
$$

<!-- 검토 메모 -->

(sec-end)=

## 마무리

끝 문단.

[^note]: 합성 예제다.
