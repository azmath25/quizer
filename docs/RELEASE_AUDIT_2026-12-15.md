# Quizer və Mimo buraxılış yoxlaması · 15 dekabr 2026

**Cari vəziyyət** — 105 bənd saxlanılır. #89–105 üzrə bu branch-in dəyişiklikləri yayımlanmayıb. Bu mərhələdə canlı bazaya, workflow versiyalarına, Hosting və Pages saytlarına müdaxilə edilməyib. Model çağırışı edilməyib. [İcra planı və ölçmələr](AI_TASK_CONTEXT_PLAN_2026-12-15.md) kodla işləyən hissələri ayrıca sınaqdan keçən hissələrdən ayırır.

**Əvvəlki buraxılış** — Quizer Firebase və [Pages](https://github.com/azmath25/quizer/actions/runs/49555829718) üçün c8746bf, [Mimo Pages](https://github.com/azmath25/mimo/actions/runs/49548685219) üçün 7d1e92b təsdiqlənmişdi. Router v2 bir sintetik sorğunu canlı model ilə tamamlamışdı. Bu, yeni branch-in canlı qəbul testi sayılmır.

Quizer üçün bu sənədin olduğu revision commit-i istifadə edin. Mimo backend üçün [6151a30](https://github.com/azmath25/mimo-backend/commit/6151a305c880de27076e5c8ca541ffdc362dbd45) və Mimo UI üçün [7d1e92b](https://github.com/azmath25/mimo/commit/7d1e92ba5ea776ded328181453cddc85a27950ea) yoxlanıb. Mimo frontend dəyişiklikləri testlərə aiddir. Studio üzrə köhnə nəzarət heşi ilə fərq ayrıca müqayisə edilib. Dörd əlavə sətir qrupu fiqur planlaması və native konfiqurasiyanın saxlanması ilə bağlıdır.

## P0 və P1 üzrə nəticələr

- [x] Quiz oxunuşu ayrıca söhbət kontekstində saxlanır. Adla tapılan quizdən Q17 → Q18 keçidi aktiv redaktə hədəfini dəyişmir. Eyni adlı nəticə olduqda seçim tələb olunur. Draft və yayımlanmış versiya ayrıca yoxlanır. Yayımlanmış versiya yoxdursa drafta səssiz keçid edilmir.
- [x] Lokal oxunuşlar AI yaddaş növbəsini artırmır. Avtomatik tarixçə və xülasə üçün lokal sual mətnləri ötürülmür. Müəllimin açıq seçdiyi mesajlarla yeni AI tapşırığı ayrıca əməliyyatdır. Firebase, Neon və fayl oxunuşlarının infrastruktur xərci ola bilər.
- [x] AI Studio və köməkçi panel diaqramları icazəli URL-lərlə göstərir. Sessiyada URL əvəzinə identifikatorlar saxlanır. Chat üçün son 30 diaqramlı oxunuşun əlaqəsi qorunur. Şəklə əlaqəli hüquqlar dəyişərsə təsvir əlçatan olmaya bilər.
- [x] Router v2 promptu mənbə, şəkil və PDF qaydalarını ayırır. Çıxış yalnız icazəli JSON formasında qəbul olunur. Sənəd üçün seçilmiş səhifələr ilkin nömrələrini saxlayır. PDF və PNG mənbələri sahiblik və SHA-256 yoxlamasından keçir.
- [x] 60 suallıq sintetik redaktə üç 20-lik hissədə yoxlanıb. Mətn uzandıqda hissələrin sayı arta bilər. 61 sual və köhnə versiya model çağırışından əvvəl dayandırılır. Bir neçə hissəyə bölünmüş redaktə toplu yerdəyişmə, əlavə və silməni dəstəkləmir.
- [x] Linked Work sənədləri, batch işlərini və quiz importlarını saxlayır. Ayrı problem yaratma və ümumi söhbət siyahıya düşmür. Aktiv link dəyişəndə əvvəlki işlər saxlanır. Xülasə 100 chat işi, 50 tək sənəd, 20 batch, 20 import və 30 quiz ilə məhdudlaşır. Əvvəllər əlaqəsi yazılmamış işlər avtomatik bərpa edilmir. İlk 100-lük sorğu bütün tarixçənin ən son 100 işi olacağına təminat vermir.
- [x] Planşet menyusu genişlənəndə ayrıca sətirdə açılır. Kiçik ekranlarda görünüş və hesab düymələri böyüdülüb. Natamam LaTeX sonrakı abzası udmur.

## 16 dekabr 2026 · Şəkil göndəriləndə MIMO_OUTCOME_UNKNOWN

- [ ] **P1 · #83** — `d0d8093` versiyasında birbaşa şəkil göndərməni düzəlt. `mimoAiHub` funksiyası `fetchImpl` vermədən yaradılır. `directImageBinding` həmin dəyəri `createExtractionTransport` funksiyasına ötürür. Şəkli Mimo-ya yükləyərkən `undefined` funksiya kimi çağırılır. Ümumi `catch` bunu `MIMO_OUTCOME_UNKNOWN` kimi göstərir. Bu konkret xəta sorğu Mimo-ya çıxmamış baş verir. Həqiqi şəbəkə xətası da eyni kodu verə bilər.
- **Lokal sübut** — Firebase-də olduğu kimi `createAiHub` çağırışında `fetchImpl` vermədən, yalnız `globalThis.fetch` üçün imitasiya ilə xəta təkrarlandı. Mövcud şəkil testi `fetchImpl` verdiyi üçün problemi tutmur. Ayrı sınaq nüsxəsində `functions/src/mimo/extraction.js` daxilində `createExtractionTransport(projectKey, fetchImpl = globalThis.fetch)` ilə 91/91 test keçdi. Düzəliş hələ tətbiq edilməyib.
- **Qəbul sınağı** — Həmin testi saxla. Eyni sorğu identifikatoru ilə yalnız bir yükləmə və bir `qnext_image_direct` icrası başlasın. Cavab söhbətdə saxlanılsın. Həqiqi şəbəkə xətasında ödənişli sorğu avtomatik təkrarlanmasın. AI Studio və üzən köməkçidə PNG/JPEG ilə canlı yoxlama qalır.

## 16 dekabr 2026 · Auto rejimində mesajın gec görünməsi

- [ ] **P1 · #4, #6, #96** — AI Studio-da Auto rejimində adi mətn göndəriləndə “Thinking…” görünür, amma mətn yazı sahəsində qalır. Gecikmə zamanı yazılan növbəti mesajın silinməsi riski də var.
- `d0d8093` versiyasında `js/pages/ai-studio.js` daxilində `chatSubmit` gözləmə göstəricisini dərhal açır. `autoTurn` əvvəlcə `chat.route` cavabını gözləyir. Workflow seçiləndən sonra `sendText` həmin an sahədə olan mətni silir və göndərilmiş mesajı göstərir. Üzən köməkçidə bu iki addım sorğudan əvvəl icra olunur (`js/components/assistant.js`).
- **Qəbul sınağı** — `chat.route` cavabını süni gecikdir. Enter və göndər düyməsi ilə ayrıca yoxla. Lokal yoxlamadan keçən mesaj dərhal söhbətdə bir dəfə görünsün, yazı sahəsi boşalsın və gözləmə göstəricisi söhbətdə qalsın. Cavab gələnədək yazılan yeni mətn uğur, xəta və ləğv zamanı qorunsun. Uğursuz mesajı əl ilə yenidən göndərmək mümkün olsun. Söhbəti dəyişdikdə gecikmiş cavab başqa söhbətə düşməsin.

## 16 dekabr 2026 · Gemini keşinin yoxlanması

- #103, #105. Adi suallarda səlahiyyətli kontekst və seçilmiş dialoq yeni sualdan əvvəl ötürülür. Hissəli quiz generasiyasında sabit tapşırıq əvvəlki yerində qalır. Yeni saxlanma xidməti, əlavə model çağırışı və ya pullu keş yaradılmır.
- 169 Functions, 44 Mimo və 3 xərc hesabatı sınağı keçdi. Eyni materialla iki fərqli sualda ortaq başlanğıc 1 144 baytdan 4 752 bayta yüksəldi. Google üzrə faktiki keş istifadəsi və endirim hələ ölçülməyib.
- Quizer sorğu sırasını dəyişir. Workflow və model üzrə keş hesabatını əldə etmək üçün Mimo backend-in bu sənəddə göstərilən versiyası da lazımdır. Təkcə Quizer üçün buraxılış skripti Mimo backend-i yeniləmir. Yeni sxem və workflow nəşri tələb olunmur.

## 16 dekabr 2026 · PDF, menyu və üzən köməkçi

- #7, #12–19, #87. Ümumi iş siyahısı **My activity → Jobs** bölməsindədir. **AI Studio → AI runs** model sorğularını və sənəd emalını göstərir. Əvvəlki keçidlər işləyir. Baş menyunun açıq və ya bağlı olması həmin tabda saxlanılır. Başlıqda əvvəlki Σ və √MathQuiz loqosu bərpa edilib.
- #41–42. 11-ci sual üçün bildirilən `\hline` xətası nümunə ilə təkrarlandı. 35 suallıq XeLaTeX sınağında 11-ci sualın `array` və 12-ci sualın `tabular` cədvəllərindəki qiymətlər PDF-dən geri oxundu. Cədvəldən kənar əmrlərin rədd edilməsi də yoxlandı. Dəyişiklik `mimoQuizPdf` funksiyasına daxildir. Təkcə Hosting yenilənərsə əvvəlki HTTP 400 cavabı qalacaq.
- #56. Üzən köməkçi aktiv sorğunun gedişini göstərir. Stop əməliyyatı mövcud sorğunun identifikatoru ilə işləyir. Pəncərəni bağlamaq sorğunu ləğv etmir. Sonrakı mesaj və fayl əvvəlki cavab üzündən silinmir. Bu sınaqda Firebase cavabları lokal olaraq əvəz edilib.
- Canlı qəbul zamanı orijinal quizin 11-ci sualını, PDF cədvəlini və müəllim hesabı ilə AI runs keçidini yoxlayın. Bu dəyişikliklər üçün deploy edilməyib.

## Son lokal yoxlamalar

- AI Studio lokal serverlə 320, 390 və 1280 px-də keçdi. İş statusu, 1/30 nəticəsi və natamam importdan imtina yoxlanıb.
- 758 tətbiq testi, 167 Functions testi və 19 route üzrə statik yoxlama keçdi. Əvvəlki mərhələdə 10 Firestore emulator sınağı keçmişdi.
- Lokal PostgreSQL-də 9 oxu yaddaş növbəsi yaratmadı. 3 qısa AI növbəsindən sonra xülasə gözlədi, 6 növbədən sonra ilk 4-ü seçildi. Sonrakı uzun mesaj ikinci hissəni aktivləşdirdi.
- 30 yerlik sınaqda 24 təsdiqlənmiş sualdan sonra yalnız 25–30 seçildi. Dörd sorğudan sonra iş bir dəqiqəlik limitə görə gözlədi. Emulatorun saatı irəli çəkildikdə arxa plan işçisi 5-ci hissəni götürdü. Mimo və söhbət yaddaşının cavabları imitasiya edildi. Riyazi dəqiqlik ayrıca yoxlanmalıdır.
- Hissəli generasiya standart olaraq sönülüdür. Aktivləşdirmə üçün həm hub, həm də planlı işçi eyni QUIZER_MIMO_NEXT və QUIZER_MIMO_QUIZ_BATCH parametrlərini tələb edir. Hər ikisi true olmalıdır. Canlı konfiqurasiya dəyişdirilməyib. Aktivləşdirmədən qabaq 30 günlük müddəti və xidmətlərin icazələrini təsdiqləyin.
- Yeni hissəli iş bitəndən 30 gün sonra önizləməyə giriş bağlanır. Arxivləmə müddəti uzatmır. AI runs → Delete preview sualları, hissə qeydlərini və ümumi vəziyyəti silir. Saxlanmış draft, quiz və ayrıca ödəniş uçotu qalır.
- Söhbət silinəndə aktiv generasiya əvvəlcə dayandırılmalıdır. Silinmə sorğusu Neon və Firestore arasında yarımçıq qalarsa, planlı işçi təkrar yoxlayır. Firestore emulatoru realdır. Söhbət yaddaşı və Mimo bu sınaqlarda imitasiya edilib.
- XeLaTeX sınağında 35 sual, Azərbaycan hərfləri, modul, norma, müqayisə işarələri və PNG bir neçə səhifədə yığıldı. Canlı HTTP 400 hələ təsdiqlənməyib.

## Əvvəlki buraxılışın lokal sübutları

| Yoxlama | Nəticə |
|---|---|
| Quizer tətbiqi və Functions | 752 və 149 test keçdi |
| Mimo frontend və backend | 154 və 49 seçilmiş backend testi keçdi. Backend-də Starlette asılılığı üzrə bir köhnəlmə xəbərdarlığı var |
| Workflow | 18 v1 və ayrıca Router v2 sxemi yoxlanıb. 10 yeni router nümunəsi Quizer parserindən keçdi |
| PostgreSQL | Təcrid edilmiş bazada miqrasiyalar, 0027 → 0028 → 0027 → 0028, təkrar sorğu, 9 lokal oxunuş və 3 AI növbəsi yoxlanıb. Router icazəsi, heş, ləğv və uğurlu cavab halları sintetik məlumatla sınaqdan keçib |
| Build və Chromium | 19 route, statik build, 7 runner və 8 müəllif ssenarisi. AI Studio 320, 390 və 1280 px enində simulyasiya edilmiş serverlə Q17, diaqram, Q18, quiz preview və yükləmə əməliyyatlarından keçib |
| PDF | XeLaTeX 35 sintetik sual, Azərbaycan hərfləri və PNG ilə PDF yığdı. Canlı Functions quizinin HTTP 400 hadisəsi açıq qalır |

## Buraxılış ardıcıllığı

1. Quizer revision budağının uzaq repodakı son commit-i ilə işləyin. Əvvəlki Firebase funksiyalarının versiyalarını, Hosting release-ni, Pages pinlərini və Cloud Run trafik bölgüsünü geri dönüş üçün qeyd edin. Qorunan iki quizin draft, publication və mənbə istinadlarını dəyişməyin.
2. Lokal yoxlama üçün Node 22 və yuxarı versiyada aşağıdakı əmrləri repo kökündən icra edin.

```bash
npm ci --no-audit --no-fund
npm ci --prefix functions --no-audit --no-fund
npm run prepare:backend
npm test
(cd functions && node --test test/*.test.mjs)
npm run verify:static
# Staging testi dist/ qovluğunu dəyişir. Son build həmişə testlərdən sonra aparılır.
npm run build
# Lokal brauzer sınaqları üçün Playwright və Chromium tələb olunur.
python3 tests/qa/navigation-assistant.py
python3 tests/qa/unified-studio.py
# PDF sınağı üçün XeLaTeX və Poppler tələb olunur.
node tests/qa/compiled-quiz.mjs
```

3. Cloud Shell-də mövcud tam buraxılış aktivdirsə `bash scripts/release/final-patch-cloudshell.sh --plan` işlədin. Bu addım planı yoxlayır. Hər iki backend-in tam buraxılışı ayrıca tələb edilərsə `bash scripts/release/next-cloudshell.sh --plan` istifadə olunur. Eyni buraxılış üçün hər iki apply yolunu işə salmayın. Bu sessiyada canlı plan icra olunmayıb.
4. Canlı dəyişikliklər təsdiqlənəndən sonra yalnız yoxlanmış [chat.route.v2.json](https://github.com/azmath25/mimo-backend/blob/6151a305c880de27076e5c8ca541ffdc362dbd45/design/quizer_next/revisions/chat.route.v2.json) üçün mövcud versiyaları tutuşdurun. V2 yoxdursa onu ayrıca nəşr edin, v1-i saxlayın. V2 artıq varsa və heş fərqlidirsə dayanın. Quizer layihəsinə versiya üzrə run icazəsi verin. Xərc həddi təsdiqlənəndən sonra Mimo üzərindən həmin layihə ilə bir adlandırılmış read sınağı aparın. Lokal parserdən keçən sadə əmr Router v2 sınağı sayılmır.
5. `node scripts/release/check-router.mjs` icra edin. Skript Cloud Run xidmətindəki DB secret istinadını və Quizer layihə açarını proses daxilində oxuyur. Giriş üçün həmin resurslara oxu icazəsi lazımdır. PostgreSQL sorğuları yalnız oxuyur. Layihənin aktiv açarı, sahiblik, sabit v2 heşi, açıq icazə və son 30 tamamlanmış işdə ən az bir düzgün adlandırılmış read cavabı təsdiqlənməlidir. Bu yoxlama yeni model çağırışı etmir. Manual mühit dəyişəni ilə bundan yan keçmək olmur.
6. Firestore indekslərini və Mimo typed flow / document job imkanlarını yoxlayın. Hazır olmayan indekslərin adı və sahələri göstərilir. Targeted patch indeks yaratmır. Yalnız bütün şərtlər ödənib canlı buraxılışa icazə veriləndə seçilmiş planın `--apply` variantını icra edin. Firebase funksiyaları Hosting-dən əvvəl yerləşdirilir. Hosting markerini gözlənilən commit-lə müqayisə edin. Quizer və Mimo Pages ayrıca buraxılır.
7. İlkin qəbulda Functions və Equations quizlərini müəllim və tələbə rolları ilə açın. 17-ci sualı, şəkilləri, cavabın saxlanmasını, səhifə yenilənməsini və submit-dən sonra PDF-i yoxlayın. Sonra adla oxunuş və davam sualını yoxlayın. Real AI sınaqlarında bir şəkil, məhdud PDF, redaktə, review, retry və cancel seçin. Xərc üzrə hədəf 1 USD, bütün qəbul üçün maksimum 5 USD-dir. Faktiki büdcəni əvvəl yoxlayın. Nəticəsi qeyri-müəyyən işi təkrar göndərməyin.
8. Xəta olarsa yeni trafik və növbəti yayımı dayandırın. Əvvəlki uyğun Hosting / Pages versiyasını və funksiya commit-ini bərpa edin. Cloud Run trafiki dəyişibsə əvvəlki sağlam revision-a qaytarın. Əvvəlki workflow pinlərini saxlayın. İdarə olunan geri dönüşdə sualları, növbələri, rezervasiyaları və ledger-i silməyin.

## Master Checklist — 105 bənd

Aşağıda ilkin auditin nömrələri saxlanıb. Statusdakı K kodun mövcudluğunu, Q qismən işi, A açıq işi, V əvvəlki yoxlamanı bildirir. Son sütun bu buraxılış üçün növbəti yoxlamanı göstərir.

| № | İş | Status | Qəbul və ya qalan iş |
|---|---|---|---|
| 1 | UI framework audit | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 2 | Vahid design system | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 3 | Ölçü/spacing/font/rəng | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 4 | Button/input/select/textarea | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 5 | Dropdown/dialog | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 6 | Spinner/thinking | Q | P1 açıqdır. Auto rejimində mesajın dərhal görünməsi üzrə 16 dekabr qeydini yoxla. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 7 | Jobs/Documents/Chat list | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 8 | Status və notification | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 9 | CSS cleanup | Q | İstifadə olunmayan 7 AI Studio CSS faylı build-dən çıxarıldı. Paket 86 423 bayt kiçildi. Bütün ekranların vizual baxışı qalır. |
| 10 | Responsive | Q | Əsas ekranlar sınaqdan keçib. Bütün səhifələr üzrə vizual baxış və CSS təmizliyi qalır |
| 11 | Profile navigation | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 12 | Home icon və logo ayrı | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 13 | Logo və Quizzes bir yerdə | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 14 | Desktop arrow | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 15 | In-flow horizontal right expansion | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 16 | Mobile left hamburger | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 17 | Logo + Quizzes mobile | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 18 | Linklər single load | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 19 | Teacher/student eyni nav structure | K | Rol və mobil menyu lokal yoxlanıb. Real cihazda son baxış qalır |
| 20 | SVG icons | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 21 | Action menu trigger yanında | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 22 | Scroll position | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 23 | Yalnız bir menu | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 24 | Outside click | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 25 | Refresh behavior | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 26 | Rename/Cancel/Archive/Delete icons | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 27 | Red Delete | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 28 | Mobile menus | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 29 | Deleting feedback | Q | Önizləmənin silinməsi və imtina brauzerdə yoxlanıb. Söhbətin təmizlənməsi yarımçıq qalarsa növbə barədə bildiriş çıxır. |
| 30 | Archiving/restoring feedback | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 31 | Cancelling feedback | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 32 | Saving feedback | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 33 | Retrying feedback | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 34 | Generating PDF feedback | K | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 35 | Double-click lock | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 36 | Yalnız aid item blocked | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 37 | Soft transition | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 38 | Error recovery | Q | Müvəqqəti status xətalarından sonra eyni icra yoxlanır. Cavabı qeyri-müəyyən yaratma sorğusu təkrarlanmır. |
| 39 | Partial refresh | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 40 | Toasts | Q | Menyu və əməliyyatların bütün səhifələrdə uğurlu və xətalı halları yoxlanmalıdır |
| 41 | Functions quiz HTTP400 | Q | Windows sətir sonları və 11-ci sualda cədvəl əmri üzrə rədd cavabı lokal düzəldilib. Orijinal Functions və Equations quizlərində canlı yoxlama qalır. |
| 42 | PDF-compatible LaTeX/diagram | K | Modul, norma, müqayisə işarələri və vektorlar əlavə edildi. Məhdud TeX əmrləri və diaqram bağlamaları saxlanılır. |
| 43 | Xətalı problem nömrəsi | K | Kompilyatorun sətir nömrəsi uyğun sual və varianta bağlanır. Xəritəyə düşməyən xətalar üçün ümumi bildiriş göstərilir. |
| 44 | Image/TikZ transport | Q | Sintetik PDF keçib. Hər iki real quiz və compiler cavabı yoxlanmalıdır |
| 45 | Bütün preview items | K | Sintetik PDF keçib. Hər iki real quiz və compiler cavabı yoxlanmalıdır |
| 46 | Detailed errors | K | 400 və 422 cavabları imitasiya edildi. 2-ci sualın B variantı düzgün tapıldı. Kompilyatorun daxili jurnalı qaytarılmadı. |
| 47 | Mimo PDF download | Q | Sintetik PDF keçib. Hər iki real quiz və compiler cavabı yoxlanmalıdır |
| 48 | Quiz speed | Q | Real şəbəkədə ilk və təkrar açılışın vaxtı ölçülməlidir |
| 49 | Prefetch next question | K | Real şəbəkədə ilk və təkrar açılışın vaxtı ölçülməlidir |
| 50 | Image cache | K | Real şəbəkədə ilk və təkrar açılışın vaxtı ölçülməlidir |
| 51 | API calls | Q | Real şəbəkədə ilk və təkrar açılışın vaxtı ölçülməlidir |
| 52 | Auth repetition | Q | Real şəbəkədə ilk və təkrar açılışın vaxtı ölçülməlidir |
| 53 | 18 AI workflows | Q | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 54 | Chat find quiz və edit | Q | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 55 | 60-question draft edit | Q | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 56 | Floating Assistant / AI Studio parity | Q | Gedişat, dayandırma, fokus və mesajın saxlanması lokal brauzerdə yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 57 | Image/PDF attachments | Q | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 58 | LaTeX QC prompts | K | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 59 | Duplicate AI request protection | K | Lokal müqavilələr yoxlanıb. Canlı workflow və istifadəçi qəbulu qalır |
| 60 | AI costs/caps audit | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 61 | Stuck jobs | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 62 | Ordinary Quizer jobs Cancel/Archive/Delete | K | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 63 | Cancel model execution | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 64 | Retry completed stages preserved | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 65 | Handwritten answers | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 66 | Accidental quiz exit | K | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 67 | Mimo typed workflow Studio compatibility | Q | Real istifadəçi, bərpa və ya worker ssenarisi ilə təsdiq lazımdır |
| 68 | Runs/Documents cleanup | V | Əlavə silinmə aparılmayıb |
| 69 | Task Manager / Workflow Manager | Q | Canlı növbə və işçi tutumu |
| 70 | Waiting for review UX | K | Canlı təsdiq və davam |
| 71 | Mimo login/logout | Q | Sessiya testləri keçib. Real login və logout qalır |
| 72 | Mimo budget/cost display | Q | Beş qeyri-müəyyən rezervasiyanın uzlaşdırılması qalır |
| 73 | Mimo shared UI principles | Q | Tam vizual baxış qalır |
| 74 | Minimal code checks | Q | Lokal build və testlər keçib |
| 75 | Changed Firebase functions deploy | V | c8746bf üçün 25 funksiya aktiv idi. Bu branch yayımlanmayıb. |
| 76 | Firebase Hosting / release marker | V | Firebase Hosting c8746bf təsdiqlənmişdi. Yeni dəyişikliklər branch-dədir. |
| 77 | Quizer Pages | V | Pages c8746bf təsdiqlənmişdi. Əl ilə buraxılış rejimi bərpa olunub. |
| 78 | Mimo frontend Pages | V | Mimo Pages 7d1e92b təsdiqlənmişdi. |
| 79 | Real teacher/student tests | A | İki rol ilə canlı qəbul qalır |
| 80 | Minimum-cost AI acceptance / bugfix | Q | Əvvəlki Router v2 sınağı 1 çağırış, $0.000155. Şəkil, PDF və redaktə qəbulu açıqdır. |
| 81 | Chat quiz LaTeX renderer | K | Natamam LaTeX düzəldilib. Real riyazi məzmunla son baxış |
| 82 | Chat Linked Work right panel | Q | Batch və import əlaqələri əlavə edilib. Tam tarixçənin səhifələnməsi qalır |
| 83 | Image Chat issue | Q | Birbaşa şəkil yükləməsində MIMO_OUTCOME_UNKNOWN təkrarlandı. 16 dekabr qeydinə bax. İlkin provider xətası ayrıca açıqdır. |
| 84 | Quiz retrieval + hybrid Auto | Q | Router v2 yayımlanmışdı. Yeni lokal marşrutların real hesablarla qəbulu qalır. |
| 85 | Document Input + Results + page selection | K | Seçilmiş səhifələr, sahiblik və heş testləri keçib. Canlı retry və original preview qalır |
| 86 | Linked Work yalnız quiz/document | Q | Quiz və sənəd filtri yenilənib. Köhnə əlaqəsiz işlər bərpa edilməyib |
| 87 | Bütün logo/icon/button redesign | Q | Əvvəlki Σ loqosu və favicon bərpa olunub. Tam ikon və marka auditi qalır |
| 88 | Domain almaq və bağlamaq | A | Domain seçimi, alış və DNS ayrıca qərardır |
| 89 | Chat quiz output recovery checker | K | Son etibarlı `\end{problem}` sərhədinə qədər ciddi parser yoxlaması ilə bərpa; yarımçıq nəticə işarələnir, original saxlanılır, import təsdiq tələb edir. 30/24 suallıq sintetik test keçib; canlı MathJax və generation testi qalır. |
| 90 | Request Understanding / Task Planner | Q | Salamlaşma, PDF müzakirəsi, sadə generasiya və konkret redaktələr lokal seçilir. Mürəkkəb niyyətlər Router-ə ötürülür. Ümumi planın təkrar istifadəsi qalır. |
| 91 | Quiz Topic Distribution Planner | Q | Azərbaycan və ingilis dillərində dəstəklənən sorğular üçün mövzu, tip və çətinlik üzrə bölgü təsdiqə çıxır. Sərbəst ifadələrin hamısı tanınmır. |
| 92 | Batch-based Quiz Generation | K | Təsdiqdən sonra hər hissə üçün ən çox 6 sual Mimo adapterinə ötürülür. İcra standart olaraq sönülüdür. Canlı sınaq gözlənilir. |
| 93 | Duplicate Question Checker | Q | Normallaşdırılmış sual mətnləri yoxlanır. Eyni mətnli fərqli variantlara müəllim baxır. Semantik yaxınlıq açıqdır. |
| 94 | Question Count Checker / Missing Question Recovery | K | Arxa plan işçisi 24/30-dan yalnız 25–30-cu suallarla davam etdi. Emulator və imitasiya edilmiş Mimo ilə yoxlanıb. |
| 95 | Incremental Artifact Storage / Final Merge | K | 30 reviziya yığıldı. 30 günlük müddət, ayrıca silinmə, yarımçıq işin baxışı, korlanmış qeyd və gecikən cavab yoxlanıb. Canlı qəbul qalır. |
| 96 | General Chat + Auto unification | K | Studio və üzən köməkçidə Auto əsas rejimdir. chat.general, qısa əmrlər və köhnə söhbətlər saxlanılır. |
| 97 | Real Task Progress / Plan details | K | Müəllim bölgünü, çağırış sayını və xərc həddini əvvəlcədən görür. Gedişat serverdə qəbul edilən sualları göstərir. |
| 98 | Final Request Fulfillment Checker | Q | Say, təkrar, sintaksis, cavab strukturu və tip üzrə yoxlamalar var. Mövzu və çətinliyin mənası, riyazi doğruluq insan baxışı tələb edir. |
| 99 | Context Manager / Efficient Transfer Routing | Q | Məcburi mətn bütöv qalır. Rejimə görə tarixçə və xülasə azalır. Uzun dialoq üçün əlavə mənbə seçimi qalır. |
| 100 | Versioned Quiz Artifact / Stable Question References | Q | Hissələrdə sıra və reviziya heşi saxlanır. Draft versiyası yoxlanır. İdxaldan sonra ilkin reviziya ilə daimi əlaqə qalır. |
| 101 | Targeted Quiz Patches | Q | Q29 lokal seçilir, seçimlər ləqəblə gedir. Bal dəyişməsi modelsizdir. Təsdiqdən əvvəl dəyişiklik və seçilmiş suallarda təkrar xəbərdarlığı göstərilir. Bütün bank üzrə yoxlama yoxdur. |
| 102 | Layered Memory and Context Compaction | Q | Xülasə üçün ölçü və istifadə həddi əlavə edilib. Lokal quiz oxunuşu AI xülasəsi yaratmır. Uzun dialoq üzrə keyfiyyət sınağı qalır. |
| 103 | Prompt Budget / Caching / Output Reservation | Q | Sabit kontekst əvvəldədir. Keş istifadəsi və təxmini qənaət ayrıca hesablanır. Model üzrə çıxış ehtiyatı qalır. |
| 104 | Workflow Context Handoff | Q | Status 15, 30 və 60 saniyəlik fasilələrlə yenidən yoxlanır. İcra identifikatoru uyğun gəlməzsə iş dayanır. Ödənişin uzlaşdırılması qalır. |
| 105 | Context Efficiency Acceptance | Q | Q29, 24/30 bərpa və xərc qeydlərinin tutuşdurulması sintetik sınaqdan keçdi. Canlı token, vaxt və xərc fərqi ölçülməyib. |
