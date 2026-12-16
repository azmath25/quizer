# Quizer sürət auditi · 16 dekabr 2026

Master Checklist #48–52. Müqayisə üçün başlanğıc versiya `22fb8f4`. Dəyişikliklər yalnız frontendə aiddir. Canlı şəbəkədə ölçmə açıq qalır.

## Təkrar açılış və giriş sessiyası

`b57ba88` versiyası ilə sonrakı düzəlişi ayrıca müqayisə etdik. Eyni tabda 100 suallıq sərbəst quiz açıldı. Bütün mətnlərin IndexedDB-yə yazıldığı təsdiqləndi. Heç bir cavab yazılmadan səhifə yeniləndi.

| Sorğu | Əvvəl | İndi |
| --- | ---: | ---: |
| `getSessionInfo` | 1 | 0 |
| `getAttempt` | 1 | 1 |
| `getAttemptQuestions` | 6 | 0 |

Bu üç sorğunun sayı lokal Chromium sınağındandır. Firebase Auth, rol dinləyicisi və seçilmiş suallar siyahısı kimi digər trafik bu cədvələ daxil deyil.

- Giriş əvvəlcədən Firebase `browserLocalPersistence` ilə saxlanırdı. Eyni domen və brauzer profilində SDK girişin bərpasını və tokenin yenilənməsini idarə edir. Yerli Firebase SDK ilə vaxtı 31 gün irəli çəkdikdə bir giriş və bir token yeniləməsi oldu. Çıxışdan sonra hesab bərpa olunmadı. Testdə identifikasiya serverinin cavabları sintetik idi.
- Profil keşi eyni tabda beş dəqiqə qüvvədədir. Oxunuş həmin müddəti uzatmır. Layihə, UID, e-poçt və təsdiq vəziyyəti yoxlanılır. Rol dinləyicisi aktiv qalır. Keş köhnəlibsə və ya rol versiyası dəyişibsə məlumat serverdən yenilənir. Bu proses istifadəçidən yenidən parol tələb etmir.
- Quizə qayıdanda brauzer yaddaşı ilə `getAttempt` paralel oxunur. Server girişə icazə verməmiş sual göstərilmir. Lazım gəldikdə yaddaş üçün əlavə 80 ms gözləmə limiti var. Yaddaş gecikərsə çatışmayan suallar serverdən gəlir. Hər paketdə keş yenidən yoxlanır.
- Tam yerli oxunuş üçün sərbəst keçid, eyni hesab, cəhd və quiz versiyası, həmçinin serverin təsdiqlədiyi sıfır cavab versiyası tələb olunur. Əvvəl cavab yazılıbsa, hətta sonra silinibsə belə, serverdən aktual cavab və versiya alınır. Sınaqda 100 mətnin hamısı üçün keş identifikatorları göndərildi. Geri keçidi bağlı imtahanda yalnız cari sual alındı. İcazə rədd ediləndə heç bir sual göstərilmədi.
- Giriş sessiyasının davam etməsi barədə [Firebase sənədi](https://firebase.google.com/docs/auth/web/auth-state-persistence) və [tokenlərin yenilənməsi](https://firebase.google.com/docs/auth/admin/manage-sessions). Yeni domenə keçid, çıxış, brauzer məlumatlarının silinməsi və ya sessiyanın ləğvi yenidən giriş tələb edə bilər.

## İlkin sürət auditində nə dəyişdi

- Giriş forması açılarkən MathJax yüklənmir. Beləliklə ilk girişdə 2 108 580 baytlıq skriptin yüklənməsi və icrası sonraya qalır. Lokal gzip ölçüsü 680 225 baytdır. Səhifəni yeniləmədən girişdən quizə keçəndə skript bir dəfə yüklənir.
- Quizə birbaşa keçiddə brauzer MathJax yükləməsinə erkən başlayır. Sessiya və quiz sorğuları onun icrasını gözləmir. Düsturlar kitabxana hazır olanda yığılır. Skripti süni şəkildə gözlətdikdə cavab sahəsi açıldı, fayl buraxıldıqda düstur göründü.
- Davam etdirilən sərbəst quizdə 20 suallıq pəncərə əvvəl hər 5 sualdan bir sürüşürdü. Keş eyni sualın təkrar alınmasına mane olurdu, lakin tez-tez cəmi 5 yeni sual üçün ayrıca sorğu yaranırdı. İndi hər dəfə maksimum iki 20-lik mətn paketi paralel gedir. Şəkillər əvvəlki kimi beş suallıq qruplarla işlənir.

## İlkin lokal ölçmə · b57ba88

Chromium 158, 390 × 844 görünüş sahəsi, hər ssenari üzrə 3 təkrarın medianı. Hər Firebase çağırışına 120 ms gecikmə verilib. Brauzerdə real tətbiq kodu, sintetik sessiya və bir düsturlu, şəkilsiz suallar işlədilib. Vaxtlar naviqasiyadan DOM elementinin yaranmasına və ya son mətn sorğusunun bitməsinə qədərdir. Ekrana çəkilmə, mobil prosessor, real Firebase və şəbəkə gecikməsi ölçülməyib.

| Ssenari | Sual sorğuları, əvvəl → indi | Forma və ya ilk cavab sahəsi, ms | İlk düstur, ms | Bütün sual mətnləri, ms |
| --- | ---: | ---: | ---: | ---: |
| Giriş forması | — | 483 → 97 | — | — |
| 1 sual | 1 → 1 | 811 → 767 | 838 → 810 | 791 → 746 |
| 30 sual | 4 → 3 | 845 → 764 | 894 → 789 | 1095 → 887 |
| 60 sual | 10 → 4 | 879 → 733 | 908 → 776 | 1279 → 984 |
| 100 sual | 18 → 6 | 742 → 731 | 776 → 758 | 1378 → 1098 |
| 100 sual, sessiya keşdə | 18 → 6 | 734 → 649 | 762 → 676 | 1363 → 1016 |
| 100 sual, geri keçid bağlı | 1 → 1 | 711 → 780 | 738 → 801 | — |

Say yalnız `getAttemptQuestions` üçündür. 100 sualda bu çağırışların sayı 67% azalıb. İlk sualın açılmasında sabit sürət artımı təsdiqlənməyib. Geri keçidi bağlı sınaqda ilk cavab sahəsi 69 ms gec görünüb. Kiçik vaxt fərqlərini real cihazlarda təkrar yoxlamaq lazımdır.

## Əməliyyatların ardıcıllığı

1. Birbaşa açılışda `js/app.js` səhifə modulunu Firebase ilə paralel yükləyir. Soyuq sessiyada rol yoxlaması gözlənir. Beş dəqiqəlik etibarlı sessiya keşində yeniləmə arxa planda gedə bilir. İlkin sınaqda hər quiz səhifəsində bir `getSessionInfo` qeydə alındı. Sual keçidində təkrarlanmadı.
2. Davam etdirmədə `getAttempt` cavabından sonra cari sual və icazə varsa növbəti sual alınır. `listStars` arxa plandadır. Yeni cəhddə `startAttempt` ilk sualı və sərbəst rejimdə ölçü imkan verdikcə daha 99 sualı qaytara bilir. Əlavə suallar üçün ümumi hədd 1 000 000 baytdır. Cədvəl davam etdirməyə aiddir.
3. Sərbəst rejimdə hazır növbəti suala keçid 6–8 ms çəkdi. Dəyişmiş cavab fonda saxlanır. Geri keçidi bağlı sınaqda yalnız ilk sual əvvəlcədən alındı. Dəyişmiş cavabın `saveAnswers` təsdiqindən sonra `navigateAttempt` başladı. Keçid 246 ms-dən 245 ms-ə dəyişdi. Hər iki rejimdə test bir yazma sorğusu gördü.
4. Müəllim redaktorunda kod üzrə import zamanı ən çox üç fayl paralel yüklənir. Hər mətn paketi ən çox 20 sual və 650 000 baytdır. 100 qısa sual üçün işin yaradılması, 5 paket və yekun təsdiq nəzərdə tutulur. Draft silmələri və yeniləmələri versiya yoxlaması ilə ardıcıl yazılır. Fayl ötürmə müddəti və yarımçıq yazmadan bərpa ayrıca ölçülməlidir.
5. AI Studio-da workflow seçimi saxlanılaraq 320, 390 və 1280 px enlərdə beş ssenari yoxlanıldı. Enter və göndər düyməsi ilə istifadəçi mesajı marşrut cavabından əvvəl göründü. Növbəti mətn qorundu, ikinci sorğu yaranmadı. Bu sınaqda model çağırılmadı. Şəkil, PDF, pop-up və Mimo cavab müddəti ayrıca yoxlanmalıdır.

## Təkrar yoxlama

Node asılılıqları, Python Playwright və Chromium tələb olunur. Sistem brauzeri üçün `CHROMIUM_EXECUTABLE` verilə bilər. Müqayisə üçün əvvəlki versiyanın ayrıca hazırlanmış statik qovluğunu `QUIZER_DIST` ilə göstərmək olar.

```sh
npm test
npm run prepare:backend
npm run verify:static
npm run build
python3 tests/qa/quiz-speed.py
FIREBASE_SDK_DIR=/path/to/firebase-esm python3 tests/qa/auth-persistence.py
BASELINE=1 QUIZER_DIST=/path/to/22fb8f4/dist python3 tests/qa/quiz-speed.py
python3 tests/qa/quiz-rules-browser.py
python3 tests/qa/unified-studio.py
```

## Növbəti yoxlamalar

- [ ] #48, #51, #52. Real mobil şəbəkədə yeni və davam etdirilən cəhdlərdə 1, 30, 60, 100 sual üçün ilk düstura qədər vaxtı ölçmək. Sessiya, cəhd və sual sorğularının payını ayırmaq. Diaqnostika üçün `sessionStorage.setItem("quizer:perf","1")`, bitirdikdən sonra `sessionStorage.removeItem("quizer:perf")`.
- [ ] #49, #50. Şəkilli suallarda sürətli keçid, zəif bağlantı, keş və hesab dəyişməsini sınamaq. Geri keçidi bağlı rejimdə ilk açılışı təkrar ölçmək.
- [ ] Əlyazma, hissəli draft saxlama və silinmədə bağlantı kəsilməsi, yenidən açılış və versiya ziddiyyətini yoxlamaq.
- [ ] Yeni frontenddə bu sınaqların ölçdüyü davranışı qorumaq. Müəllim və şagirdin real sınağından sonra domen keçidini yoxlamaq.
