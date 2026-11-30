# Context Lab — เว็บ live demo พร้อมรัน

เปิดโฟลเดอร์นี้ใน VS Code แล้วรันด้วย Python 3.10 ขึ้นไป ใช้ได้บน Windows / macOS / Linux
ไม่ต้องลง pip packages, Node.js, CUDA หรือโหลดโมเดล 27B ลงเครื่อง

## 1. เปิดเว็บใน VS Code

1. แตก ZIP ก่อน อย่ารันจากใน ZIP
2. VS Code → File → Open Folder → เลือกโฟลเดอร์ `Adaptive_Context_Live_Demo`
3. Terminal → New Terminal แล้วรัน:

```powershell
python server.py
```

Windows ถ้า `python` ใช้ไม่ได้ ให้ใช้:

```powershell
py -3 server.py
```

macOS / Linux:

```bash
python3 server.py
```

เว็บจะเปิดที่ **http://127.0.0.1:8765** อัตโนมัติ ถ้าไม่เปิด ให้คัดลอก URL ไปเปิดใน browser
หยุด server ด้วย `Ctrl+C` ใน terminal

Windows ดับเบิลคลิก `start_demo.bat` ได้ด้วย หรือใช้ปุ่ม Run and Debug ใน VS Code ด้วย configuration ที่เตรียมให้ (ต้องมี Python extension / Python Debugger)

หาก port ชน:

```powershell
python server.py --port 8766
```

## 2. เลือก input prompt จาก dataset

- Dropdown **Input prompt · HotpotQA** มีครบ 200 คำถามจากชุด evaluation ที่ใช้ทดลองเดิม
- การเลือกหนึ่งคำถามจะเลือก source passages ของข้อนั้นให้ด้วย ไม่ต้องคัดลอก context เอง
- ช่องค้นหาค้นจากคำในคำถามและชื่อหมวด เช่น `war`, `Naruto`, `canal`
- เคส `★` ถูกนำไว้ด้านบนเพื่อใช้พรีเซ็นต์ ที่เหลือเรียงตามคำถาม
- คำถาม บริบท และข้อความใน UI เป็นภาษาอังกฤษ

## 3. วิธีเล่น

1. ใช้โจทย์ที่เลือกไว้ หรือกด **Change question** เพื่อเลือกโจทย์อื่น (ช่องค้นหาไม่จำเป็นต้องกรอก)
2. ค่าเริ่มต้นเป็น **Automatic + checks** เปลี่ยนวิธีหรือโหมดคำตอบได้ใน **Demo settings**
3. กด **Start** ในแต่ละขั้นเพื่อเล่น visualization แล้วกด **Next** หลังเห็นผล กด **Replay visualization** เพื่อดูภาพซ้ำ หรือเลือก **More options → Play automatically** เพื่อเล่นต่อเนื่อง
4. แต่ละช่วงแสดง Input → Attention → Commitment → Selection → Verification → Reconsideration (ถ้ามี) → Answer
5. เมื่อถึง Answer กด **Start recorded answer** เพื่อเปิดคำตอบเดิม หรือ **Start Qwen answer** เพื่อเรียก API หนึ่งครั้งตามโหมดที่เลือก
6. แถบ Read / Rank / Select / Check / Answer กดเพื่อข้ามไปช่วงนั้นได้ แต่ละขั้นรอให้กด Start ก่อนเปิดผล
7. เปิด **Look under the hood** เพื่อดูสูตร คะแนน และ **Sentence inspector** พร้อมตัวกรองประโยค
8. เลือก **More options → Presentation view** เพื่อซ่อนส่วนเกริ่นและการตั้งค่า กดซ้ำเพื่อกลับ
9. เลือก **More options → Export JSON** เพื่อเก็บ trace, context และคำตอบที่แสดง ไม่มี API key อยู่ใน export

ภาพเคลื่อนไหวเป็นการเปิดเผยคะแนนและ trace ที่คำนวณไว้สำหรับโจทย์นั้น ไม่ใช่การแสดงความคิดภายในของ LLM กฎเลือกข้อความและตรวจ coverage รันบน Python เมื่อเตรียมโจทย์; Qwen ถูกเรียกเฉพาะขั้นคำตอบในโหมด Live รองรับการตั้งค่า reduced motion ของระบบ

ปุ่ม `N` หรือ `→` = ถัดไป, `P` หรือ `←` = ย้อนกลับ เมื่อไม่ได้โฟกัสอยู่ในช่องกรอกข้อมูล
ใช้ F11 ของ browser ได้ถ้าต้องการเต็มจอ

## 4. Replay กับ Live ต่างกันอย่างไร

| ส่วน | Recorded replay | Live Qwen API |
|---|---|---|
| คำถาม / source | จาก 200 ข้อเดิม | จาก 200 ข้อเดิม |
| MiniLM similarity scores | features ที่คำนวณไว้ล่วงหน้าด้วย revision เดิม | features เดียวกัน |
| Qwen context token counts | จำนวน token ของ ranked prefixes ที่นับไว้ด้วย tokenizer เดิม | จำนวน token เดียวกัน |
| Controller / verifier | Python คำนวณใหม่ทุก request | Python คำนวณใหม่ทุก request |
| การสร้างคำตอบ | เปิดผลที่บันทึกจาก experiment จริง | ส่ง final context ให้ Qwen ตอบใหม่ |
| อินเทอร์เน็ต / key | ไม่ต้องใช้ | ต้องใช้ |

เพื่อให้เปิดจากโน้ตบุ๊กได้ทันที demo จึงเตรียม **sentence scores และ exact prefix token counts** ไว้แล้ว
ทุกครั้งที่เปลี่ยนโจทย์หรือวิธี โปรแกรมเลือก level, เลือกประโยค, ตรวจ coverage และคำนวณ trace ใหม่ใน `engine.py`
ไม่ได้สุ่มคะแนนหรือจำลองการเลือก level
ตัว frontend ค่อย ๆ เปิดเผย trace ตามจังหวะพรีเซ็นต์ ไม่ได้แสร้งว่าโมเดลกำลังคิดระหว่าง animation

Live mode ใช้ **หนึ่ง Qwen request เมื่อสร้างคำตอบสุดท้าย** ไม่ถาม Qwen ในแต่ละ verification round
ถ้ากด Run demo จะเดินจนครบและสร้างคำตอบให้ หากเดินเองจะรอให้กดปุ่มสร้างคำตอบ
คำตอบสดอาจต่างจากผลที่บันทึกแม้ temperature = 0 เพราะบริการอาจไม่ deterministic

Replay จับคู่กับ context ที่บันทึกจริง ถ้าเลือก Manual level แล้วไม่มีคำตอบสำหรับ context ชุดนั้น โปรแกรมจะแจ้งว่า unavailable และไม่แต่งคำตอบขึ้นมา
สามารถดู context / coverage ได้ตามปกติ แล้วเลือก Live เพื่อให้ตอบใหม่

## 5. ตั้ง Qwen API เฉพาะบนเครื่องตัวเอง

1. คัดลอก `.env.example` เป็น `.env`
2. ใส่ key ลง `.env` โดยตรงผ่าน VS Code:

```dotenv
DASHSCOPE_API_KEY=YOUR_KEY_HERE
QWEN_MODEL=qwen3.8-27b
QWEN_BASE_URL=https://ap-southeast-1.maas.qwencloudapi.com/compatible-mode/v1
```

3. หยุดแล้วเปิด server ใหม่
4. เลือก **Live Qwen API · new answer** แล้วกด Run demo หรือ Generate live answer

Key จะอยู่ที่ Python server ไม่ส่งไป browser และไม่ใส่ใน ZIP นี้
ไม่ต้องส่ง key ในแชต หาก key ที่เคยส่งในแชตยังใช้งานอยู่ ให้เปลี่ยนเป็น key ใหม่ก่อนใช้งาน
Server โหลด environment variables ก่อน `.env`; ถ้าตั้งตัวแปรในเครื่องไว้อยู่แล้ว ตัวแปรนั้นจะมีลำดับความสำคัญสูงกว่า
API key / endpoint / model ต้องอยู่ใน region และสิทธิ์บริการที่ตรงกัน

ใช้ OpenAI-compatible HTTP protocol ของ QwenCloud ไม่ต้องติดตั้ง DashScope SDK:
https://docs.qwencloud.com/api-reference/chat/openai-chat
ค่าที่ตั้งไว้ให้ตรงกับ experiment: temperature 0, seed 42, thinking off, max output 64 tokens
มีค่าใช้บริการตามบัญชี API ของผู้ใช้ เว็บไม่แสดงค่าใช้จ่ายสมมติ

## 6. เคสแนะนำสำหรับพรีเซ็นต์

| ค้นหา / เคส | สิ่งที่แสดง |
|---|---|
| Demo 1 · Livesey Hal War Memorial | L=1,123 ≤1,202 → เริ่ม 80%; selected 884 tokens; anchor `60` หาย → ขยาย 100% |
| Demo 2 · Baadshah | เริ่ม 40% → 60%; เก็บ evidence ได้เพิ่ม แต่คำตอบเดิมถูกอยู่แล้ว |
| Demo 3 · Kung Fu Magoo / Naruto | 80% →100%; กู้คำตอบใน experiment เดิมได้ |
| Initial 40% / 60% / 80% | โชว์ตัวอย่าง controller เลือก level ต่างกันและยอมรับโดยไม่ขยาย |
| Limitation · company produced the 1978 movie | monitor ผ่าน แต่ evidence ยังไม่ครบและคำตอบผิด |
| Provider-blocked · Phileas Fogg | 60% →80%; คำขอถูก provider block — ไม่ใช่ reasoning failure ของคำตอบว่าง |

## 7. Demo script ประมาณ 90 วินาที

1. **0–15 วินาที:** เลือก Demo 1 บอกว่ารับคำถามและ 10 source passages จาก HotpotQA
2. **15–30:** ที่ Attention ชี้ ranking และ D; ที่ Commitment ชี้ L=1,123 จึงเลือก 80% ตามกฎแรก
3. **30–50:** ที่ Selection เหลือ 884 tokens แล้วที่ Verification ชี้ anchor `60` ที่หาย
4. **50–65:** กดต่อให้เห็น Reconsideration เปลี่ยน 80 →100% โดยยังไม่เรียก Qwen
5. **65–80:** เปิดคำตอบสุดท้าย `World War II`; กดดู saved comparisons เพื่อเห็น Adaptive เดิมตอบ `World War I`
6. **80–90:** บอกว่าคำตอบเปรียบเทียบเป็นคนละ policy call ใน experiment เดิม แล้วสรุปว่าระบบตรวจ context ก่อนตอบ ไม่ได้อ่านคำตอบผิดแล้วค่อยแก้

กรณีสาธิต Live ให้เผื่อเวลา API และใช้ Replay เป็นโหมดซ้อมที่ทำงาน offline

## 8. Algorithm และ cognitive

`engine.py` แบ่งเป็น `observe`, `controller`, `select`, `verify`, `plan`

- **Selective attention:** ใช้ cosine similarity เพื่อจัดอันดับประโยคตาม question
- **Working context:** จำกัดข้อความที่ส่งให้โมเดลตอบ แต่ source เต็มยังอยู่ให้ verifier ตรวจ
- **Commitment:** เลือก initial budget จาก L, D และ comparison cue
- **Monitoring:** ตรวจ anchors, salient mass ≥85%, candidate passages และ salient numbers
- **Reconsideration:** ขยาย 40 →60 →80 →100% เมื่อไม่ผ่าน; แต่ละเคสเริ่มจาก level ที่ controller เลือก

เป็น functional cognitive control pattern ไม่มี DQN, online learning, persistent memory หรือการฝึก policy ใหม่
ตัว compressor ใน implementation นี้เป็น sentence selection ด้วย MiniLM ไม่ได้ใช้ COMI
Full-context fallback เป็น stop condition ไม่ใช่หลักฐานว่าคำตอบจะถูก

## 9. ผลทดลองที่รวมไว้ในเว็บ

Tab **Experiment results** แสดงตาราง 5 วิธี EM/F1/evidence recall/context savings/provider-blocked และกราฟเปรียบเทียบ
ใช้ผล recorded aggregate 200 ข้อเดิม ไม่ใช่ผล benchmark ใหม่จากการเล่น demo
Verified ลด context 31.74% ได้ F1 77.99 เทียบกับ Full F1 84.01
เพิ่มจาก Adaptive 0.55 จุด แต่ paired 95% interval [-0.23, +1.77] ยังไม่ยืนยัน gain ชัดเจน

## 10. โครงสร้างไฟล์

- `server.py` — local HTTP server, Qwen adapter, replay matcher, evaluation หลังตอบ
- `engine.py` — controller / sentence selection / coverage verification แบบ label-blind
- `static/index.html`, `style.css`, `app.js` — UI สำหรับ walkthrough
- `data/cases.json` — public questions, source sentences, MiniLM scores, ranking, exact prefix counts
- `data/evaluation.json` — reference / gold supporting facts / saved outputs; ไม่ส่งเข้า engine
- `data/summary.json` — ผล aggregate 5 วิธี
- `.vscode/launch.json` — VS Code debugger configuration
- `tests/test_demo.py` — checks ของ data, engine, replay, HTTP และ mocked live adapter

รัน checks (ไม่เรียก API / ไม่เสียค่าใช้บริการ):

```powershell
python -m unittest discover -s tests -v
```

## 11. ถ้ารันไม่ได้

| อาการ | วิธีแก้ |
|---|---|
| `python` not found | ติดตั้ง Python 3.10+ จาก python.org และเลือก Add Python to PATH หรือใช้ `py -3` |
| Browser ไม่เปิด | เปิด http://127.0.0.1:8765 ด้วยตัวเอง แล้วคง terminal server ไว้ |
| Port busy | ใช้ `--port 8766` |
| ตั้ง key แล้วไม่เห็น | หยุดและเปิด server ใหม่ ตรวจชื่อ `.env` ว่าไม่ใช่ `.env.txt` |
| HTTP 401 /403 /404 | ตรวจ key, region, endpoint และสิทธิ์ model ใน QwenCloud |
| Provider blocked | แสดงเป็น blocked และไม่มีคำตอบ ไม่แก้ source เพื่อหลบ filter |
| Timeout | ตรวจสถานะและการเชื่อมต่อก่อนกดใหม่ โปรแกรมไม่ retry ให้อัตโนมัติ |
| Manual replay unavailable | Context นั้นไม่มีผลบันทึก ใช้ Live หรือกลับไป policy ที่มี record |

## Sources / provenance

- HotpotQA: https://hotpotqa.github.io/ ; https://aclanthology.org/D18-1259/
- HotpotQA repository / data usage: https://github.com/hotpotqa/hotpot
- Sentence embedding: `sentence-transformers/all-MiniLM-L6-v2` revision `1110a243fdf4706b3f48f1d95db1a4f5529b4d41`
- Qwen tokenizer: `Qwen/Qwen3.8-27B` revision `37561816e66b5b9153b1b64c10968c18c1e6f4a0`
- 200 evaluation questions, seed42; 40 disjoint calibration contexts
- Frozen prefix selections ถูก cross-check กับ measured outcomes ทั้ง 1,000 records ก่อนจัดแพ็ก

เนื้อหาบริบทจาก dataset ยังคงสิทธิ์ตามแหล่งข้อมูลเดิม โค้ด demo นี้จัดทำเพื่อโครงงานและการสาธิตของผู้ใช้
