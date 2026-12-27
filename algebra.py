"""Exact classroom matrix arithmetic with auditable row operations."""
import re
from fractions import Fraction as F

from solver import ModelError


def parse(raw):
    if not isinstance(raw, list) or not 1 <= len(raw) <= 8:
        raise ModelError("矩陣須有 1–8 列。")
    matrix = []
    for row in raw:
        if not isinstance(row, list) or not 1 <= len(row) <= 8 or len(row) != len(raw[0]):
            raise ModelError("每列須有相同數量的元素，最多 8 欄。")
        line = []
        for v in row:
            token = str(v).strip()
            if len(token) > 14 or not re.fullmatch(r'[+-]?(?:\d+/\d+|\d+\.?\d*|\.\d+)', token):
                raise ModelError("請輸入整數、小數或分數（例如 -2/3），每格最多 14 字。")
            try:
                line.append(F(token))
            except ZeroDivisionError:
                raise ModelError("分母不能是 0。")
        matrix.append(line)
    return matrix


def eye(n):
    return [[F(i == j) for j in range(n)] for i in range(n)]


def mul(a, b):
    if len(a[0]) != len(b):
        raise ModelError("A 的欄數必須等於 B 的列數。")
    return [[sum(x*y for x, y in zip(row, col)) for col in zip(*b)] for row in a]


def reduce_rows(a, n, steps):
    """Transform only the first n columns to RREF, carrying any augmented block."""
    pivots, det = [], F(1)
    for c in range(n):
        r = len(pivots)
        k = next((i for i in range(r, len(a)) if a[i][c]), None)
        if k is None:
            continue
        pivots.append(c)
        if k != r:
            a[r], a[k] = a[k], a[r]
            det *= -1
            steps.append((f"R{r+1} ↔ R{k+1}", a.copy()))
        v = a[r][c]
        det *= v
        if v != 1:
            a[r] = [x/v for x in a[r]]
            steps.append((f"R{r+1} ← ({1/v}) R{r+1}", a.copy()))
        for i in range(len(a)):
            v = a[i][c]
            if i != r and v:
                a[i] = [x-v*y for x, y in zip(a[i], a[r])]
                steps.append((f"R{i+1} ← R{i+1} − ({v}) R{r+1}", a.copy()))
    return pivots, det if len(pivots) == n else F(0)


def analyze(data):
    if not isinstance(data, dict):
        raise ModelError("請填入矩陣。")
    op = data.get("op")
    a = parse(data.get("A"))
    m, n = len(a), len(a[0])
    steps, note = [], []
    if op in ("inv", "det", "power", "inverseB", "diag") and m != n:
        raise ModelError("此運算需要方陣。")
    if op in ("add", "sub", "mul", "solve", "span", "inverseB"):
        b = parse(data.get("B"))
        if op != "mul" and len(b) != m:
            raise ModelError("A 與 B 的列數需相同。")
    if op in ("add", "sub", "mul", "transpose"):
        if op == "transpose":
            ans = list(map(list, zip(*a)))
            steps = [(f"原矩陣的第 {i+1} 欄成為第 {i+1} 列", [r]) for i, r in enumerate(ans)]
        elif op == "mul":
            ans = mul(a, b)
            for i, r in enumerate(a):
                for j, c in enumerate(zip(*b)):
                    terms = ' + '.join(f"({x})×({y})" for x, y in zip(r, c))
                    steps.append((f"C[{i+1},{j+1}] = {terms} = {ans[i][j]}", []))
        else:
            if len(b[0]) != n:
                raise ModelError("加減法需要相同大小的矩陣。")
            sign = 1 if op == "add" else -1
            ans = [[x+sign*y for x, y in zip(u, v)] for u, v in zip(a, b)]
            for i in range(m):
                for j in range(n):
                    steps.append((f"C[{i+1},{j+1}] = {a[i][j]} {'+' if sign==1 else '−'} ({b[i][j]}) = {ans[i][j]}", []))
    elif op in ("power", "diag"):
        k = data.get("k")
        if type(k) is not int or abs(k) > 12:
            raise ModelError("次方請填 −12 到 12 的整數。")
        base = a
        if op == "diag":
            p, d = parse(data.get("P")), parse(data.get("D"))
            if any(len(x)!=n or len(x[0])!=n for x in (p,d)) or any(d[i][j] for i in range(n) for j in range(n) if i!=j):
                raise ModelError("請確認 P、D 與 A 同階，且 D 為對角矩陣。")
            aug = [r+s for r,s in zip(p,eye(n))]
            if len(reduce_rows(aug,n,[])[0]) < n or mul(a,p) != mul(p,d):
                raise ModelError("請檢查 P 是否可逆，以及 AP 是否等於 PD。")
            pinv = [r[n:] for r in aug]
            steps.extend([("AP = PD，驗證通過",mul(a,p)), ("P⁻¹",pinv)])
            base = d
        if k < 0:
            aug = [r+s for r,s in zip(base,eye(n))]
            if len(reduce_rows(aug,n,steps)[0]) < n:
                raise ModelError("不可逆矩陣不能取負次方。")
            base = [r[n:] for r in aug]
        ans = eye(n)
        steps.append(("零次方為 I",ans))
        for i in range(abs(k)):
            ans = mul(ans,base)
            steps.append((f"{'D' if op=='diag' else 'A'} 的第 {(i+1)*(1 if k>0 else -1)} 次方",ans))
        if op=="diag":
            ans = mul(mul(p,ans),pinv)
            steps.append(("代入 P Dᵏ P⁻¹",ans))
    elif op in ("rref", "solve", "span", "inv", "det", "inverseB"):
        if op in ("span", "solve") and len(b[0]) != 1:
            raise ModelError("右側須為一個欄向量。")
        right = eye(n) if op == "inv" else b if op in ("solve","span","inverseB") else [[] for _ in a]
        aug = [r+s for r,s in zip(a,right)]
        steps.append(("起始矩陣",aug.copy()))
        pivots, det = reduce_rows(aug,n,steps)
        rank = len(pivots)
        free = [j for j in range(n) if j not in pivots]
        note.append(f"rank = {rank}　nullity = {n-rank}　主元欄為 " + ("、".join(str(j+1) for j in pivots) or "無"))
        if op == "det":
            ans = [[det]]
            steps.append((f"交換列使符號反轉，縮放前的主元相乘並計入符號。缺少主元則為 0。det A = {det}", []))
        elif op in ("inv","inverseB"):
            ans = [r[n:] for r in aug] if rank == n else []
            note.append("可逆，左側已化為 I。" if ans else "不可逆，左側無法化為 I。")
        else:
            ans = [r[:n] for r in aug]
            note.append(("欄向量線性獨立" if not free else "欄向量線性相依") + ("，可張成" if rank==m else "，無法張成") + f" ℝ^{m}。")
            for j in free:
                terms = " + ".join(f"({aug[i][j]})a{c+1}" for i,c in enumerate(pivots) if aug[i][j])
                note.append(f"a{j+1} = {terms or '0'}")
            if op in ("span", "solve"):
                if any(r[n] for r in aug[rank:]):
                    ans = []
                    note.insert(0,"無解，b 不在欄向量的 Span 中。")
                    steps.append(("左側為零但右側非零，方程式矛盾。",aug))
                else:
                    ans = [[F(0)] for _ in range(n)]
                    for i,c in enumerate(pivots):
                        ans[c] = [aug[i][n]]
                    note.insert(0, ("無限多解，下方為自由變數取 0 的特解。" if free else "唯一解。") + "b 在 Span 中。")
                    for j in free:
                        v = [[F(0)] for _ in range(n)]
                        v[j] = [F(1)]
                        for i,c in enumerate(pivots):
                            v[c] = [-aug[i][j]]
                        steps.append((f"通解在特解上加任意倍的下列向量（自由變數 x{j+1}）",v))
                    steps.append(("代回 A x = b",mul(a,ans)))
    else:
        raise ModelError("未知的矩陣運算。")
    def serialize(matrix):
        return [list(map(str, r)) for r in matrix]
    return dict(answer=serialize(ans), notes=note,
                steps=[dict(title=t,matrix=serialize(mat)) for t,mat in steps])
