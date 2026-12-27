/* Atemwetter – Atemübungen: Texte, Takt, Belege und Gruppen (ohne Bildschirmzugriff).
   Reihenfolge der Gruppen und Übungen = Reihenfolge am Bildschirm. Aufgenommen wird nur, wozu es Studien an Menschen gibt.
   Alle Quellen sind über PubMed geprüft. „ev“ nennt immer auch, was nicht gewirkt hat oder nicht untersucht ist.
   phases: [Wort im Kreis, Sekunden, Größe des Kreises]. dur: Dauer in Sekunden, die zu Beginn eingestellt ist.
   gain: wofür die Übung gut sein kann, sichtbar und kurz. fit: einstellbare Atemzeiten; die Vorgabe steht in phases.
   set = die Knöpfe mit ihrem Rahmen, need = so lang muss das Ausatmen (zweiter Knopf) mindestens sein, tell = Sätze darunter.
   Wo der Rahmen nicht aus einer Studie kommt, steht das dabei. */
const COCHRANE = 'Eine Cochrane-Übersicht ist eine besonders sorgfältige Zusammenfassung vieler Studien. ';

export const GOALS = [
  { id: 'ruhe', name: 'Ruhe', ex: ['ruhig', 'seufzer', 'box', 'schlaf'] },
  { id: 'asthma', name: 'Asthma', ex: ['bauch', 'nase'], view: 'asthma', more: 'Tageshinweise und Warnzeichen bei Asthma' },
  { id: 'copd', name: 'COPD', ex: ['lippen', 'gehen', 'schleim'], view: 'copd', more: 'Tageshinweise und Warnzeichen bei COPD' },
  { id: 'nase', name: 'Summen', ex: ['summen'], view: 'allergie', more: 'Pollen-Check bei Allergie' }];

/** Eine einstellbare Zeit: Name am Knopf, Wort in der Kurzfassung, Rahmen, betroffene Teile des Takts (at) und Zeilen der Anleitung (step). */
const one = (name, word, min, max, at, step, unit = 'Sekunden') => ({ name, word, min, max, at, step, unit });
const FRAME = 'Der Rahmen ist unser Vorschlag. ', short = e => 'Wird dir die Luft knapp? Dann ' + (timesOf(e).some((n, i) => n > e.fit.set[i].min) ? 'stell kürzere Zeiten ein.' : 'atme normal weiter.'), ours = e => FRAME + short(e);
const each = e => roundOf(e) + ' Sekunden je Atemzug. ';
const quiet = (word, n, a, b) => Array.from({ length: n }, () => [[word[0], a, .8], [word[1], b, .55]]).flat();

export const EX = [
  { id: 'ruhig', name: 'Ruhige Atmung', short: 'Ruhig', use: 'Für eine Pause zwischendurch',
    desc: 'Langsam atmen, weniger als 10 Atemzüge pro Minute. Das Ausatmen dauert länger als das Einatmen.',
    steps: ['Aufrecht und bequem sitzen. Schultern locker.', '4 Sekunden ruhig durch die Nase einatmen.', '6 Sekunden langsam ausatmen, durch die Nase oder den Mund.', 'Nicht tiefer atmen als angenehm, nur langsamer.'],
    phases: [['Einatmen', 4, 1], ['Ausatmen', 6, .55]],
    fit: { set: [one('Einatmen', 'ein', 3, 5, [0], [1]), one('Ausatmen', 'aus', 5, 8, [1], [2])], need: a => a + 1,
      tell: e => 'Das sind rund ' + Math.round(60 / roundOf(e)) + ' Atemzüge pro Minute. In den Studien waren es weniger als 10. ' + ours(e) },
    level: 'Übersicht kleiner Studien · Gesunde',
    ev: 'Forschende haben 15 kleine Studien mit gesunden Menschen zusammengefasst. Wer langsamer als 10-mal pro Minute atmete, fühlte sich entspannter. Auch der Herzschlag passte sich besser an. Das ist ein Zeichen für Entspannung. Eine neuere Studie mit 400 Personen hat genauer verglichen. Eine Gruppe atmete langsam, die andere in normalem Tempo. Nach 4 Wochen war der Stress in beiden Gruppen gleich stark gesunken. Vielleicht hilft also schon die tägliche Pause. Über Krankheiten sagen diese Studien nichts.',
    src: [['Zaccaro et al. 2018, Frontiers in Human Neuroscience', '10.3389/fnhum.2018.00353'], ['Fincham et al. 2023, Scientific Reports', '10.1038/s41598-023-49279-8']] },

  { id: 'seufzer', name: 'Seufzer-Atmung', short: 'Seufzer', use: 'Wenn du angespannt bist', dur: 300,
    desc: 'Zweimal hintereinander einatmen, dann ganz lange ausatmen. Wie ein tiefer Seufzer.',
    steps: ['Bequem sitzen oder liegen.', '3 Sekunden durch die Nase einatmen.', 'Gleich noch einen kleinen Zug Luft dazu.', '6 Sekunden langsam durch den Mund ausatmen. Dabei darf ein Ton entstehen, wie beim Seufzen.'],
    phases: [['Einatmen', 3, .85], ['Noch etwas', 1, 1], ['Lange aus', 6, .55]],
    fit: { set: [one('Einatmen', 'ein', 2, 4, [0], [1]), one('Lange ausatmen', 'aus', 5, 8, [2], [3])], need: a => a + 2,
      tell: e => each(e) + 'Das Ausatmen bleibt immer der längste Teil. Die Studie gab keine festen Sekunden vor. ' + ours(e) },
    level: 'Studie mit Zufalls-Gruppen · Gesunde',
    ev: 'Eine Studie aus Stanford hat 108 gesunde Erwachsene untersucht. Der Zufall teilte sie in 4 Gruppen. Diese Atmung übten 30 Personen, 1 Monat lang 5 Minuten am Tag. Ihre Stimmung wurde besser als mit einer stillen Meditation. Sie atmeten danach auch in Ruhe etwas langsamer. Die Anspannung sank in allen Gruppen ähnlich. Beim Schlaf war kein Effekt zu sehen. Das ist erst eine einzelne, eher kleine Studie. Die Sekunden in der App sind unser Vorschlag.',
    src: [['Balban et al. 2023, Cell Reports Medicine', '10.1016/j.xcrm.2022.100895']] },

  { id: 'box', name: 'Box-Atmung', short: 'Box', use: 'Vor einer stressigen Situation',
    desc: 'Vier gleich lange Teile wie die Seiten einer Box: einatmen, halten, ausatmen, halten. Auch „Navy-SEAL-Atmung“ genannt.',
    steps: ['4 Sekunden durch die Nase einatmen.', '4 Sekunden die Luft locker halten.', '4 Sekunden ausatmen.', '4 Sekunden ohne Luft locker warten. Dann von vorn.'],
    warn: 'Mit einer Lungen- oder Herzkrankheit: das Halten weglassen.',
    phases: [['Einatmen', 4, 1], ['Halten', 4, 1], ['Ausatmen', 4, .55], ['Halten', 4, .55]],
    fit: { set: [one('Jeder Teil', 'Sekunden je Teil', 3, 6, [0, 1, 2, 3], [0, 1, 2, 3])],
      tell: e => each(e) + 'Alle vier Teile bleiben gleich lang. In der Studie übte jeder mit seiner eigenen Zeit, 3 bis 10 Sekunden. Hier sind höchstens 6 möglich. ' + short(e) },
    level: 'Erfahrungsbericht und Studie · Gesunde',
    ev: 'Bekannt gemacht hat die Box-Atmung Mark Divine, ein früherer Navy SEAL. Die Navy SEALs sind eine Spezial-Einheit der US-Marine. Sie nutzen die Übung, um unter Stress ruhig und klar zu bleiben. Das ist ein Erfahrungsbericht, keine Studie. Eine Studie mit Zufalls-Gruppen aus Stanford hat mehrere Atemübungen getestet. Gesunde Erwachsene übten 1 Monat lang 5 Minuten am Tag. Die Atemübungen hoben die Stimmung mehr als eine Meditation. Am meisten half aber die Seufzer-Atmung, nicht die Box-Atmung.',
    src: [['Balban et al. 2023, Cell Reports Medicine', '10.1016/j.xcrm.2022.100895']] },

  { id: 'schlaf', name: 'Einschlaf-Atmung', short: 'Schlaf', use: 'Abends im Bett', dur: 600, night: true,
    desc: 'Ruhige Bauchatmung im Liegen. Du atmest mindestens doppelt so lange aus wie ein. Der Bildschirm wird dabei dunkel und schaltet sich danach von selbst ab.',
    steps: ['Hinlegen und das Licht ausmachen. Das Handy neben dich legen.', 'Eine Hand auf den Bauch legen.', '3 Sekunden durch die Nase in den Bauch atmen.', '6 Sekunden langsam ausatmen, durch die Nase oder den Mund.', 'Schweifen die Gedanken ab? Einfach zum Atem zurückkehren.'],
    phases: [['Einatmen', 3, 1], ['Ausatmen', 6, .55]],
    fit: { set: [one('Einatmen', 'ein', 3, 5, [0], [2]), one('Ausatmen', 'aus', 6, 10, [1], [3])], need: a => 2 * a,
      tell: e => each(e) + 'Das Ausatmen bleibt mindestens doppelt so lang wie das Einatmen. ' + ours(e) },
    level: 'Studie mit Vergleich · Gesunde',
    ev: 'Eine Studie hat 217 gesunde Menschen vor dem Schlafen untersucht. Sie testeten an 4 Abenden verschiedene Methoden in zufälliger Reihenfolge. Mit Bauchatmung schliefen sie schneller ein als mit einem eintönigen Geräusch. Bei den Männern allein war der Unterschied nicht klar. Eine ältere, sehr kleine Studie hat 14 Menschen mit schlechtem Schlaf untersucht. Sie atmeten vor dem Zubettgehen 20 Minuten langsam. Danach schliefen sie schneller ein und wachten seltener auf. Hilft es, länger aus- als einzuatmen? In einem Versuch mit 30 Menschen entspannte langes Ausatmen mehr als langes Einatmen. Eine Studie mit 100 Menschen über 12 Wochen verglich es mit gleich langem Atmen. Dort war kein klarer Unterschied zu sehen. Beim Einschlafen wurde das nicht geprüft. Die Sekunden in der App sind unser Vorschlag. Schläfst du seit Wochen schlecht? Dann lass dich ärztlich beraten.',
    src: [['Shumov et al. 2026, Zhurnal Nevrologii i Psikhiatrii', '10.17116/jnevro202612605223'], ['Tsai et al. 2015, Psychophysiology', '10.1111/psyp.12333'], ['Van Diest et al. 2014, Applied Psychophysiology and Biofeedback', '10.1007/s10484-014-9253-x'], ['Birdee et al. 2023, Complementary Therapies in Medicine', '10.1016/j.ctim.2023.102937']] },

  { id: 'bauch', name: 'Bauchatmung', short: 'Bauchatmung', use: 'Die Grundübung für jeden Tag',
    desc: 'Du atmest in den Bauch statt in die Brust. Eine Hand liegt auf dem Bauch, eine auf der Brust.',
    steps: ['Eine Hand auf den Bauch, eine auf die Brust legen.', '3 Sekunden durch die Nase einatmen. Die Hand am Bauch hebt sich. Die Hand auf der Brust bleibt fast ruhig.', '4 Sekunden entspannt ausatmen, durch die Nase oder den Mund.', 'Mit der Zeit darf das Ausatmen länger werden.'],
    phases: [['Einatmen', 3, 1], ['Ausatmen', 4, .55]],
    fit: { set: [one('Einatmen', 'ein', 2, 4, [0], [1]), one('Ausatmen', 'aus', 3, 7, [1], [2])], need: a => a + 1,
      tell: e => each(e) + 'Das Ausatmen bleibt länger als das Einatmen. ' + ours(e) },
    level: 'Cochrane-Übersicht · Asthma',
    ev: COCHRANE + 'Diese hier fasst 22 Studien mit 2.880 Erwachsenen mit Asthma zusammen. Meist ging es um Atemübungen aus dem Yoga. Nach 3 Monaten war die Lebensqualität besser. Dieses Ergebnis ist mittelmäßig sicher. Bei den Asthma-Beschwerden und der Lungenfunktion war das Ergebnis nicht klar. Zur Bauchatmung allein gab es nur 1 Studie.',
    src: [['Santino et al. 2020, Cochrane Database of Systematic Reviews', '10.1002/14651858.CD001277.pub4']] },

  { id: 'nase', name: 'Ruhige Nasenatmung', short: 'Nasenatmung', use: 'Leise und sanft atmen, an ruhigen Tagen',
    desc: 'Leise, sanft und langsam durch die Nase atmen. Übe das an guten Tagen, nicht bei einem Anfall.',
    steps: ['Aufrecht sitzen. Schultern und Bauch locker lassen.', '3 Sekunden durch die Nase einatmen. So leise, dass du es kaum hörst.', '4 Sekunden durch die Nase ausatmen.', '1 Sekunde Pause. Dann kommt der nächste Atemzug von selbst.'],
    phases: [['Einatmen', 3, .85], ['Ausatmen', 4, .55], ['Pause', 1, .55]],
    fit: { set: [one('Einatmen', 'ein', 2, 4, [0], [1]), one('Ausatmen', 'aus', 3, 6, [1], [2])], need: a => a + 1,
      tell: e => each(e) + 'Das Ausatmen bleibt länger als das Einatmen. Die Pause bleibt kurz. ' + ours(e) },
    level: 'Studie mit Zufalls-Gruppen · Asthma',
    ev: 'Eine Studie aus Großbritannien hat 655 Menschen mit Asthma 1 Jahr lang begleitet. Ein Teil lernte Bauchatmung, Nasenatmung, langsames Atmen und kurze Pausen. Das ging mit einem Film für daheim gleich gut wie mit Physiotherapie. Ihre Lebensqualität wurde etwas besser als ohne Übungen. Lungenfunktion und Entzündung blieben gleich. Die Übung ersetzt also keine Medikamente. Geprüft wurde das ganze Programm, nicht die Nasenatmung allein. Eine Übersicht von 2026 mit 15 Studien kommt zu einem ähnlichen Ergebnis. Die meisten dieser Studien hatten aber Schwächen.',
    src: [['Bruton et al. 2018, The Lancet Respiratory Medicine', '10.1016/S2213-2600(17)30474-5'], ['Crespo-Lessmann et al. 2026, F1000Research', '10.12688/f1000research.180230.2']] },

  { id: 'lippen', name: 'Lippenbremse', short: 'Lippenbremse', use: 'Wenn die Luft knapp wird',
    desc: 'Durch die Nase ein. Durch locker geschlossene Lippen mindestens doppelt so lange aus. Eine bekannte Übung aus der Atemtherapie.',
    steps: ['2 Sekunden durch die Nase einatmen.', 'Lippen locker aufeinanderlegen. Als wolltest du eine Kerze sanft flackern lassen.', '4 Sekunden durch die fast geschlossenen Lippen ausatmen.', 'Nicht pressen. Das Ausatmen bleibt leicht.'],
    phases: [['Einatmen', 2, 1], ['Ausatmen', 4, .55]],
    fit: { set: [one('Einatmen', 'ein', 2, 4, [0], [0]), one('Ausatmen', 'aus', 4, 8, [1], [2])], need: a => 2 * a,
      tell: e => each(e) + 'Das Ausatmen bleibt mindestens doppelt so lang. Das raten auch Fachleute. Wie lange du einatmest, richtet sich nach dir. Es soll leicht bleiben.' },
    level: 'Cochrane-Übersicht · COPD',
    ev: COCHRANE + 'Diese hier fasst 16 Studien mit 1.233 Menschen mit COPD zusammen. Sie machten 4 bis 15 Wochen lang Atemübungen. Danach konnten sie weiter gehen. Das wurde mit einem Geh-Test gemessen: Wie weit kommt man in 6 Minuten? Für die Lippenbremse allein zeigt das aber nur 1 Studie. Bei Atemnot und Lebensqualität war kein klarer Effekt zu sehen. Nebenwirkungen gab es keine. Fachleute haben 2024 eine Anleitung für daheim erstellt. Sie rät: doppelt so lange aus- wie einatmen. Wie lange man einatmet, richtet sich nach der Person.',
    src: [['Holland et al. 2012, Cochrane Database of Systematic Reviews', '10.1002/14651858.CD008250.pub2'], ['Huang et al. 2024, International Journal of Older People Nursing', '10.1111/opn.12627']] },

  { id: 'gehen', name: 'Atmen beim Gehen', short: 'Beim Gehen', use: 'Auf Wegen und Stiegen',
    desc: 'Im Takt deiner Schritte atmen: kurz ein, mindestens doppelt so lange mit der Lippenbremse aus. Hier lernst du den Takt.',
    steps: ['Zuerst im Stehen üben. Dann das Handy einstecken und losgehen.', '2 Schritte lang durch die Nase einatmen.', '4 Schritte lang durch fast geschlossene Lippen ausatmen.', 'Auf Stiegen: beim Einatmen stehen bleiben, beim Ausatmen steigen. Immer am Geländer festhalten.', 'Wird die Luft knapp? Stehen bleiben, abstützen und mit der Lippenbremse weiteratmen.'],
    warn: 'Bei Lungenfibrose (vernarbte Lunge) ist diese Technik beim Gehen nicht geeignet.', dur: 60,
    phases: [['Ein: 2 Schritte', 2, 1], ['Aus: 4 Schritte', 4, .55]],
    fit: { set: [one('Einatmen', 'Schritte ein', 2, 3, [0], [1], 'Schritte'), one('Ausatmen', 'Schritte aus', 4, 6, [1], [2], 'Schritte')], need: a => 2 * a,
      tell: () => 'Beim Üben zählt 1 Schritt als 1 Sekunde. Das Ausatmen bleibt mindestens doppelt so lang. Auf Stiegen sind kurze Zeiten leichter. ' + FRAME },
    level: 'Kleine Studie · COPD',
    ev: 'Eine kleine Studie hat 32 Menschen mit mittlerer bis schwerer COPD untersucht. Sie gingen zweimal so lange wie möglich: einmal mit, einmal ohne Lippenbremse. Mit Lippenbremse schafften sie im Schnitt 37 Sekunden mehr. Der Sauerstoff im Blut sank etwas weniger. Das Gefühl der Atemnot war aber gleich. Für Stiegen haben wir keine eigene Studie gefunden. Dieser Tipp kommt aus der Atemtherapie. Bei Krankheiten mit vernarbter Lunge ist es anders. In einer Studie mit 35 Betroffenen kamen sie mit Lippenbremse weniger weit. Sie hatten auch mehr Atemnot.',
    src: [['Faager et al. 2008, Clinical Rehabilitation', '10.1177/0269215508088986'], ['Parisien-La Salle et al. 2019, Journal of Cardiopulmonary Rehabilitation and Prevention', '10.1097/HCR.0000000000000387']] },

  { id: 'schleim', name: 'Schleim lösen', short: 'Schleim lösen', use: 'Wenn Schleim festsitzt',
    desc: 'Ruhig atmen, dreimal tief atmen, dann den Schleim mit einem „Ha“ nach oben bringen.',
    steps: ['Aufrecht sitzen. Ein Taschentuch bereitlegen.', 'Dreimal ruhig durch die Nase in den Bauch atmen.', 'Dreimal tief durch die Nase einatmen, kurz halten, locker ausatmen. Dann wieder ruhig atmen.', 'Zweimal „Ha“: mit offenem Mund kräftig aushauchen. So, als wolltest du eine Brille anhauchen.', 'Kommt Schleim hoch? Abhusten und ruhig weiteratmen.'],
    warn: 'Bei Blut im Schleim, Schmerzen oder pfeifendem Atem: aufhören und ärztlich abklären. Lass dir die Technik am besten einmal in der Physiotherapie zeigen.',
    phases: [...quiet(['Ruhig ein', 'Ruhig aus'], 3, 3, 4), ...Array.from({ length: 3 }, () => [['Tief ein', 4, 1], ['Halten', 2, 1], ['Locker aus', 4, .55]]).flat(), ...quiet(['Ruhig ein', 'Ruhig aus'], 2, 3, 4), ['Einatmen', 3, .8], ['Haaa!', 2, .55], ['Einatmen', 3, .8], ['Haaa!', 2, .55], ['Abhusten', 8, .6]],
    fit: { set: [one('Tief einatmen', 'tief ein', 3, 5, [6, 9, 12], []), one('Luft halten', 'halten', 1, 3, [7, 10, 13], []), one('Zeit zum Abhusten', 'abhusten', 6, 12, [23], [])],
      tell: e => 'Eine Runde dauert ' + roundOf(e) + ' Sekunden. Halte die Luft nur kurz und locker. ' + ours(e) },
    level: 'Cochrane-Übersicht · COPD',
    ev: COCHRANE + 'Diese hier fasst 28 kleine Studien mit 907 Menschen mit COPD zusammen. Geprüft wurden verschiedene Techniken zum Schleimlösen. Sie waren sicher und brachten kleine Vorteile. Bei einer starken Verschlechterung im Spital brauchten weniger Menschen ein Gerät zum Atmen. Auf lange Sicht gab es nicht klar weniger Verschlechterungen. Eine zweite Übersicht mit 24 Studien hat genau diese Technik geprüft. Dabei ging es um verschiedene Lungenkrankheiten. In der ersten Stunde kam damit etwas mehr Schleim heraus. Viele Studien sind klein und nicht sehr zuverlässig.',
    src: [['Osadnik et al. 2012, Cochrane Database of Systematic Reviews', '10.1002/14651858.CD008328.pub2'], ['Lewis et al. 2012, Respiratory Medicine', '10.1016/j.rmed.2011.10.014']] },

  { id: 'summen', name: 'Summ-Atmung', short: 'Summen', use: 'Für Nase und Nebenhöhlen', dur: 60,
    desc: 'Durch die Nase einatmen und beim Ausatmen mit geschlossenem Mund summen.',
    steps: ['Bequem sitzen. Wer mag, schließt die Augen.', '4 Sekunden durch die Nase einatmen.', '8 Sekunden mit geschlossenem Mund summen, wie eine Biene.', 'Etwa 5-mal wiederholen. In der Studie übte man zweimal am Tag.'],
    warn: 'Bei Fieber, Ohrenschmerzen oder starken Schmerzen im Gesicht: nicht üben und ärztlich abklären.',
    phases: [['Einatmen', 4, 1], ['Summen', 8, .55]],
    level: 'Kleine Studien · Nebenhöhlen, Ruhe, Asthma',
    gain: [['Nebenhöhlen', 'Summen lüftet sie. Das hilft vielleicht bei langer Entzündung.'], ['Ruhe', 'Entspannt etwa gleich gut wie langsames Atmen.'], ['Asthma', 'Kinder hatten mit Medikamenten und Summen weniger Beschwerden.']],
    fit: { set: [one('Einatmen', 'ein', 3, 5, [0], [1]), one('Summen', 'summen', 5, 9, [1], [2])],
      tell: e => each(e) + (roundOf(e) >= 12 ? 'In der Studie war das der beste Bereich. ' : 'Das ist kürzer als empfohlen. Es passt gut für den Anfang. ') + 'Einstellbar ist, was in der Studie geprüft wurde. ' + short(e) },
    ev: 'Nebenhöhlen: Eine Studie aus Indien hat 60 Menschen mit lange entzündeten Nebenhöhlen untersucht. Alle bekamen die übliche Behandlung mit Nasenspray und Nasenspülung. Die Hälfte übte zusätzlich zweimal am Tag das Summen. Nach 1 und 4 Wochen gab es keinen klaren Unterschied. Nach 12 Wochen hatten die Summenden etwas weniger Beschwerden. Eine Mess-Studie mit 10 Gesunden zeigt, was dabei passiert. Beim Summen kommt viel mehr Luft aus den Nebenhöhlen als beim stillen Ausatmen. Zu Heuschnupfen haben wir keine Studie gefunden.\n\n'
      + 'Atemzeiten: Eine Studie hat 4 Atemlängen beim Summen verglichen. 118 Menschen summten je 90 Sekunden lang. Der Herzschlag passte sich bei 12 und 14 Sekunden je Atemzug am besten an. Das ist ein Zeichen für Entspannung. Darum schlagen wir 4 Sekunden ein und 8 Sekunden Summen vor.\n\n'
      + 'Ruhe: In einem Versuch mit 16 Gesunden wirkte Summen etwa gleich wie langsames Atmen. Ein zweiter mit 24 Gesunden kam zum Schluss: Es liegt am langen Ausatmen, nicht am Ton. Beim Gefühl von Stress und Angst war dort kein Unterschied zu sehen.\n\n'
      + 'Asthma: Eine Studie hat 110 Kinder und Jugendliche mit Asthma untersucht. Die Hälfte summte und sang „Om“, zusätzlich zu den Medikamenten. Nach 12 Wochen hatten 68 von 100 ihr Asthma gut im Griff. Ohne Üben waren es 39 von 100. Die Lungenfunktion blieb gleich. Alle wussten, wer übt. Das macht das Ergebnis unsicherer.\n\n'
      + 'Kein Nutzen: Gedächtnis und Reaktion wurden durch Summen nicht besser.',
    src: [['Abishek et al. 2019, International Journal of Yoga', '10.4103/ijoy.IJOY_32_18'], ['Weitzberg und Lundberg 2002, American Journal of Respiratory and Critical Care Medicine', '10.1164/rccm.200202-138BC'], ['Trivedi et al. 2023, International Journal of Yoga', '10.4103/ijoy.ijoy_113_23'], ['Woo und Kim 2025, Physiology & Behavior', '10.1016/j.physbeh.2025.114972'], ['Kim et al. 2026, Applied Psychophysiology and Biofeedback', '10.1007/s10484-026-09772-y'], ['Yadav et al. 2024, Journal of Asthma', '10.1080/02770903.2023.2267113'], ['Francis et al. 2024, PLOS ONE', '10.1371/journal.pone.0301268']] }];

export const exById = id => EX.find(e => e.id === id);
export const goalOf = id => GOALS.find(g => g.ex.includes(id));
/** Die einstellbaren Zeiten einer Übung, in der Reihenfolge der Knöpfe. */
export const timesOf = e => e.fit.set.map(k => e.phases[k.at[0]][1]);
/** Eigene Atemzeiten einsetzen: im Takt und in der Anleitung. Alles außerhalb des Rahmens wird auf den Rand gesetzt, Unbrauchbares auf die Vorgabe.
    Verlangt die Übung ein langes Ausatmen (need), wird das Ausatmen bei Bedarf mit verlängert. */
export function tuned(e, own){
  const { set, need } = e.fit, std = timesOf(e), t = set.map((k, i) => { const n = Array.isArray(own) ? Math.round(own[i]) : NaN; return Number.isFinite(n) ? Math.min(k.max, Math.max(k.min, n)) : std[i]; });
  if(need) t[1] = Math.max(t[1], need(t[0]));
  const phases = e.phases.map(p => [...p]), steps = [...e.steps];
  set.forEach((k, i) => { k.at.forEach(n => { phases[n][1] = t[i]; phases[n][0] = phases[n][0].replace(/\d+/, t[i]); }); k.step.forEach(n => { steps[n] = steps[n].replace(/^\d+/, t[i]); }); });
  return { ...e, phases, steps };
}
/** Dauer einer Runde in Sekunden. */
export const roundOf = e => e.phases.reduce((s, p) => s + p[1], 0);
/** Ganze Runden, die am besten zur gewünschten Dauer passen, mindestens eine. So endet jede Übung nach dem Ausatmen und die Restzeit stimmt. */
export const plan = (e, seconds) => Math.max(1, Math.round(seconds / roundOf(e))) * roundOf(e);
