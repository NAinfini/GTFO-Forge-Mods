import type {ForgeTemplate} from '../../../forge/template-library.ts';
import type {BehaviorTutorial, BehaviorTutorialStep, TutorialText} from './tutorial-types.ts';
import {tutorialCopy as text, tutorialFill} from './tutorial-texts.ts';
import {languages} from '../../../shared/i18n/languages.ts';
import {localized} from '../../../shared/i18n/i18n.ts';

const step = (title: string, body: string): BehaviorTutorialStep => ({title: text(title), body: text(body)});
interface OfficialLesson {
    summary: TutorialText;
    requirements: TutorialText;
    steps: readonly BehaviorTutorialStep[];
    gameCheck: TutorialText;
}
const lesson = (
    summary: TutorialText,
    requirements: TutorialText,
    first: BehaviorTutorialStep,
    second: BehaviorTutorialStep,
    gameCheck: TutorialText
): OfficialLesson => ({summary, requirements, steps: [first, second], gameCheck});

// Teaching copy is deliberately separate from template notes: some notes describe historical
// wiring or use authoring identifiers. The editable example remains the actual official template.
// Every new official template needs a reviewed lesson; there is no generic fallback lesson.
const lessons = (): Readonly<Record<string, OfficialLesson>> => ({
    't-alarm-door': lesson(
        text('official.t-alarm-door.summary'),
        text('official.t-alarm-door.requirements'),
        step('official.t-alarm-door.step.1.title', 'official.t-alarm-door.step.1.body'),
        step('official.t-alarm-door.step.2.title', 'official.t-alarm-door.step.2.body'),
        text('official.t-alarm-door.gameCheck')
    ),
    't-alarm-downgrade': lesson(
        text('official.t-alarm-downgrade.summary'),
        text('official.t-alarm-downgrade.requirements'),
        step('official.t-alarm-downgrade.step.1.title', 'official.t-alarm-downgrade.step.1.body'),
        step('official.t-alarm-downgrade.step.2.title', 'official.t-alarm-downgrade.step.2.body'),
        text('official.t-alarm-downgrade.gameCheck')
    ),
    't-alarm-term': lesson(
        text('official.t-alarm-term.summary'),
        text('official.t-alarm-term.requirements'),
        step('official.t-alarm-term.step.1.title', 'official.t-alarm-term.step.1.body'),
        step('official.t-alarm-term.step.2.title', 'official.t-alarm-term.step.2.body'),
        text('official.t-alarm-term.gameCheck')
    ),
    't-ammo-station': lesson(
        text('official.t-ammo-station.summary'),
        text('official.t-ammo-station.requirements'),
        step('official.t-ammo-station.step.1.title', 'official.t-ammo-station.step.1.body'),
        step('official.t-ammo-station.step.2.title', 'official.t-ammo-station.step.2.body'),
        text('official.t-ammo-station.gameCheck')
    ),
    't-auto-aim': lesson(
        text('official.t-auto-aim.summary'),
        text('official.t-auto-aim.requirements'),
        step('official.t-auto-aim.step.1.title', 'official.t-auto-aim.step.1.body'),
        step('official.t-auto-aim.step.2.title', 'official.t-auto-aim.step.2.body'),
        text('official.t-auto-aim.gameCheck')
    ),
    't-big-pickup-risk': lesson(
        text('official.t-big-pickup-risk.summary'),
        text('official.t-big-pickup-risk.requirements'),
        step('official.t-big-pickup-risk.step.1.title', 'official.t-big-pickup-risk.step.1.body'),
        step('official.t-big-pickup-risk.step.2.title', 'official.t-big-pickup-risk.step.2.body'),
        text('official.t-big-pickup-risk.gameCheck')
    ),
    't-boss': lesson(
        text('official.t-boss.summary'),
        text('official.t-boss.requirements'),
        step('official.t-boss.step.1.title', 'official.t-boss.step.1.body'),
        step('official.t-boss.step.2.title', 'official.t-boss.step.2.body'),
        text('official.t-boss.gameCheck')
    ),
    't-burst-mine': lesson(
        text('official.t-burst-mine.summary'),
        text('official.t-burst-mine.requirements'),
        step('official.t-burst-mine.step.1.title', 'official.t-burst-mine.step.1.body'),
        step('official.t-burst-mine.step.2.title', 'official.t-burst-mine.step.2.body'),
        text('official.t-burst-mine.gameCheck')
    ),
    't-clear-zone': lesson(
        text('official.t-clear-zone.summary'),
        text('official.t-clear-zone.requirements'),
        step('official.t-clear-zone.step.1.title', 'official.t-clear-zone.step.1.body'),
        step('official.t-clear-zone.step.2.title', 'official.t-clear-zone.step.2.body'),
        text('official.t-clear-zone.gameCheck')
    ),
    't-consumable-area': lesson(
        text('official.t-consumable-area.summary'),
        text('official.t-consumable-area.requirements'),
        step('official.t-consumable-area.step.1.title', 'official.t-consumable-area.step.1.body'),
        step('official.t-consumable-area.step.2.title', 'official.t-consumable-area.step.2.body'),
        text('official.t-consumable-area.gameCheck')
    ),
    't-consumable-teammate': lesson(
        text('official.t-consumable-teammate.summary'),
        text('official.t-consumable-teammate.requirements'),
        step('official.t-consumable-teammate.step.1.title', 'official.t-consumable-teammate.step.1.body'),
        step('official.t-consumable-teammate.step.2.title', 'official.t-consumable-teammate.step.2.body'),
        text('official.t-consumable-teammate.gameCheck')
    ),
    't-consumable-throw': lesson(
        text('official.t-consumable-throw.summary'),
        text('official.t-consumable-throw.requirements'),
        step('official.t-consumable-throw.step.1.title', 'official.t-consumable-throw.step.1.body'),
        step('official.t-consumable-throw.step.2.title', 'official.t-consumable-throw.step.2.body'),
        text('official.t-consumable-throw.gameCheck')
    ),
    't-death-scream': lesson(
        text('official.t-death-scream.summary'),
        text('official.t-death-scream.requirements'),
        step('official.t-death-scream.step.1.title', 'official.t-death-scream.step.1.body'),
        step('official.t-death-scream.step.2.title', 'official.t-death-scream.step.2.body'),
        text('official.t-death-scream.gameCheck')
    ),
    't-deploy-blast': lesson(
        text('official.t-deploy-blast.summary'),
        text('official.t-deploy-blast.requirements'),
        step('official.t-deploy-blast.step.1.title', 'official.t-deploy-blast.step.1.body'),
        step('official.t-deploy-blast.step.2.title', 'official.t-deploy-blast.step.2.body'),
        text('official.t-deploy-blast.gameCheck')
    ),
    't-emp-enemy': lesson(
        text('official.t-emp-enemy.summary'),
        text('official.t-emp-enemy.requirements'),
        step('official.t-emp-enemy.step.1.title', 'official.t-emp-enemy.step.1.body'),
        step('official.t-emp-enemy.step.2.title', 'official.t-emp-enemy.step.2.body'),
        text('official.t-emp-enemy.gameCheck')
    ),
    't-emp-pulse': lesson(
        text('official.t-emp-pulse.summary'),
        text('official.t-emp-pulse.requirements'),
        step('official.t-emp-pulse.step.1.title', 'official.t-emp-pulse.step.1.body'),
        step('official.t-emp-pulse.step.2.title', 'official.t-emp-pulse.step.2.body'),
        text('official.t-emp-pulse.gameCheck')
    ),
    't-emp-zone': lesson(
        text('official.t-emp-zone.summary'),
        text('official.t-emp-zone.requirements'),
        step('official.t-emp-zone.step.1.title', 'official.t-emp-zone.step.1.body'),
        step('official.t-emp-zone.step.2.title', 'official.t-emp-zone.step.2.body'),
        text('official.t-emp-zone.gameCheck')
    ),
    't-enemy-attack-bleed': lesson(
        text('official.t-enemy-attack-bleed.summary'),
        text('official.t-enemy-attack-bleed.requirements'),
        step('official.t-enemy-attack-bleed.step.1.title', 'official.t-enemy-attack-bleed.step.1.body'),
        step('official.t-enemy-attack-bleed.step.2.title', 'official.t-enemy-attack-bleed.step.2.body'),
        text('official.t-enemy-attack-bleed.gameCheck')
    ),
    't-enemy-attack-explosion': lesson(
        text('official.t-enemy-attack-explosion.summary'),
        text('official.t-enemy-attack-explosion.requirements'),
        step('official.t-enemy-attack-explosion.step.1.title', 'official.t-enemy-attack-explosion.step.1.body'),
        step('official.t-enemy-attack-explosion.step.2.title', 'official.t-enemy-attack-explosion.step.2.body'),
        text('official.t-enemy-attack-explosion.gameCheck')
    ),
    't-enemy-attack-infection': lesson(
        text('official.t-enemy-attack-infection.summary'),
        text('official.t-enemy-attack-infection.requirements'),
        step('official.t-enemy-attack-infection.step.1.title', 'official.t-enemy-attack-infection.step.1.body'),
        step('official.t-enemy-attack-infection.step.2.title', 'official.t-enemy-attack-infection.step.2.body'),
        text('official.t-enemy-attack-infection.gameCheck')
    ),
    't-enemy-attack-knockback': lesson(
        text('official.t-enemy-attack-knockback.summary'),
        text('official.t-enemy-attack-knockback.requirements'),
        step('official.t-enemy-attack-knockback.step.1.title', 'official.t-enemy-attack-knockback.step.1.body'),
        step('official.t-enemy-attack-knockback.step.2.title', 'official.t-enemy-attack-knockback.step.2.body'),
        text('official.t-enemy-attack-knockback.gameCheck')
    ),
    't-enemy-drain-stamina': lesson(
        text('official.t-enemy-drain-stamina.summary'),
        text('official.t-enemy-drain-stamina.requirements'),
        step('official.t-enemy-drain-stamina.step.1.title', 'official.t-enemy-drain-stamina.step.1.body'),
        step('official.t-enemy-drain-stamina.step.2.title', 'official.t-enemy-drain-stamina.step.2.body'),
        text('official.t-enemy-drain-stamina.gameCheck')
    ),
    't-enemy-door-breaker': lesson(
        text('official.t-enemy-door-breaker.summary'),
        text('official.t-enemy-door-breaker.requirements'),
        step('official.t-enemy-door-breaker.step.1.title', 'official.t-enemy-door-breaker.step.1.body'),
        step('official.t-enemy-door-breaker.step.2.title', 'official.t-enemy-door-breaker.step.2.body'),
        text('official.t-enemy-door-breaker.gameCheck')
    ),
    't-enemy-event': lesson(
        text('official.t-enemy-event.summary'),
        text('official.t-enemy-event.requirements'),
        step('official.t-enemy-event.step.1.title', 'official.t-enemy-event.step.1.body'),
        step('official.t-enemy-event.step.2.title', 'official.t-enemy-event.step.2.body'),
        text('official.t-enemy-event.gameCheck')
    ),
    't-enemy-health-lock': lesson(
        text('official.t-enemy-health-lock.summary'),
        text('official.t-enemy-health-lock.requirements'),
        step('official.t-enemy-health-lock.step.1.title', 'official.t-enemy-health-lock.step.1.body'),
        step('official.t-enemy-health-lock.step.2.title', 'official.t-enemy-health-lock.step.2.body'),
        text('official.t-enemy-health-lock.gameCheck')
    ),
    't-enemy-damaged-regeneration': lesson(
        text('official.t-enemy-damaged-regeneration.summary'),
        text('official.t-enemy-damaged-regeneration.requirements'),
        step('official.t-enemy-damaged-regeneration.step.1.title', 'official.t-enemy-damaged-regeneration.step.1.body'),
        step('official.t-enemy-damaged-regeneration.step.2.title', 'official.t-enemy-damaged-regeneration.step.2.body'),
        text('official.t-enemy-damaged-regeneration.gameCheck')
    ),
    't-enemy-hit-screen-liquid': lesson(
        text('official.t-enemy-hit-screen-liquid.summary'),
        text('official.t-enemy-hit-screen-liquid.requirements'),
        step('official.t-enemy-hit-screen-liquid.step.1.title', 'official.t-enemy-hit-screen-liquid.step.1.body'),
        step('official.t-enemy-hit-screen-liquid.step.2.title', 'official.t-enemy-hit-screen-liquid.step.2.body'),
        text('official.t-enemy-hit-screen-liquid.gameCheck')
    ),
    't-enemy-regeneration': lesson(
        text('official.t-enemy-regeneration.summary'),
        text('official.t-enemy-regeneration.requirements'),
        step('official.t-enemy-regeneration.step.1.title', 'official.t-enemy-regeneration.step.1.body'),
        step('official.t-enemy-regeneration.step.2.title', 'official.t-enemy-regeneration.step.2.body'),
        text('official.t-enemy-regeneration.gameCheck')
    ),
    't-generators': lesson(
        text('official.t-generators.summary'),
        text('official.t-generators.requirements'),
        step('official.t-generators.step.1.title', 'official.t-generators.step.1.body'),
        step('official.t-generators.step.2.title', 'official.t-generators.step.2.body'),
        text('official.t-generators.gameCheck')
    ),
    't-glue-mine': lesson(
        text('official.t-glue-mine.summary'),
        text('official.t-glue-mine.requirements'),
        step('official.t-glue-mine.step.1.title', 'official.t-glue-mine.step.1.body'),
        step('official.t-glue-mine.step.2.title', 'official.t-glue-mine.step.2.body'),
        text('official.t-glue-mine.gameCheck')
    ),
    't-hit-mark': lesson(
        text('official.t-hit-mark.summary'),
        text('official.t-hit-mark.requirements'),
        step('official.t-hit-mark.step.1.title', 'official.t-hit-mark.step.1.body'),
        step('official.t-hit-mark.step.2.title', 'official.t-hit-mark.step.2.body'),
        text('official.t-hit-mark.gameCheck')
    ),
    't-infection-down-penalty': lesson(
        text('official.t-infection-down-penalty.summary'),
        text('official.t-infection-down-penalty.requirements'),
        step('official.t-infection-down-penalty.step.1.title', 'official.t-infection-down-penalty.step.1.body'),
        step('official.t-infection-down-penalty.step.2.title', 'official.t-infection-down-penalty.step.2.body'),
        text('official.t-infection-down-penalty.gameCheck')
    ),
    't-infection-spread': lesson(
        text('official.t-infection-spread.summary'),
        text('official.t-infection-spread.requirements'),
        step('official.t-infection-spread.step.1.title', 'official.t-infection-spread.step.1.body'),
        step('official.t-infection-spread.step.2.title', 'official.t-infection-spread.step.2.body'),
        text('official.t-infection-spread.gameCheck')
    ),
    't-keycard': lesson(
        text('official.t-keycard.summary'),
        text('official.t-keycard.requirements'),
        step('official.t-keycard.step.1.title', 'official.t-keycard.step.1.body'),
        step('official.t-keycard.step.2.title', 'official.t-keycard.step.2.body'),
        text('official.t-keycard.gameCheck')
    ),
    't-difficulty-level': lesson(
        text('official.t-difficulty-level.summary'),
        text('official.t-difficulty-level.requirements'),
        step('official.t-difficulty-level.step.1.title', 'official.t-difficulty-level.step.1.body'),
        step('official.t-difficulty-level.step.2.title', 'official.t-difficulty-level.step.2.body'),
        text('official.t-difficulty-level.gameCheck')
    ),
    't-difficulty-button': lesson(
        text('official.t-difficulty-button.summary'),
        text('official.t-difficulty-button.requirements'),
        step('official.t-difficulty-button.step.1.title', 'official.t-difficulty-button.step.1.body'),
        step('official.t-difficulty-button.step.2.title', 'official.t-difficulty-button.step.2.body'),
        text('official.t-difficulty-button.gameCheck')
    ),
    't-difficulty-adaptive': lesson(
        text('official.t-difficulty-adaptive.summary'),
        text('official.t-difficulty-adaptive.requirements'),
        step('official.t-difficulty-adaptive.step.1.title', 'official.t-difficulty-adaptive.step.1.body'),
        step('official.t-difficulty-adaptive.step.2.title', 'official.t-difficulty-adaptive.step.2.body'),
        text('official.t-difficulty-adaptive.gameCheck')
    ),
    't-difficulty-spawner': lesson(
        text('official.t-difficulty-spawner.summary'),
        text('official.t-difficulty-spawner.requirements'),
        step('official.t-difficulty-spawner.step.1.title', 'official.t-difficulty-spawner.step.1.body'),
        step('official.t-difficulty-spawner.step.2.title', 'official.t-difficulty-spawner.step.2.body'),
        text('official.t-difficulty-spawner.gameCheck')
    ),
    't-difficulty-extra-enemies': lesson(
        text('official.t-difficulty-extra-enemies.summary'),
        text('official.t-difficulty-extra-enemies.requirements'),
        step('official.t-difficulty-extra-enemies.step.1.title', 'official.t-difficulty-extra-enemies.step.1.body'),
        step('official.t-difficulty-extra-enemies.step.2.title', 'official.t-difficulty-extra-enemies.step.2.body'),
        text('official.t-difficulty-extra-enemies.gameCheck')
    ),
    't-killstreak': lesson(
        text('official.t-killstreak.summary'),
        text('official.t-killstreak.requirements'),
        step('official.t-killstreak.step.1.title', 'official.t-killstreak.step.1.body'),
        step('official.t-killstreak.step.2.title', 'official.t-killstreak.step.2.body'),
        text('official.t-killstreak.gameCheck')
    ),
    't-elevator-exit-teleport': lesson(
        text('official.t-elevator-exit-teleport.summary'),
        text('official.t-elevator-exit-teleport.requirements'),
        step('official.t-elevator-exit-teleport.step.1.title', 'official.t-elevator-exit-teleport.step.1.body'),
        step('official.t-elevator-exit-teleport.step.2.title', 'official.t-elevator-exit-teleport.step.2.body'),
        text('official.t-elevator-exit-teleport.gameCheck')
    ),
    't-level-teleport': lesson(
        text('official.t-level-teleport.summary'),
        text('official.t-level-teleport.requirements'),
        step('official.t-level-teleport.step.1.title', 'official.t-level-teleport.step.1.body'),
        step('official.t-level-teleport.step.2.title', 'official.t-level-teleport.step.2.body'),
        text('official.t-level-teleport.gameCheck')
    ),
    't-level-timer': lesson(
        text('official.t-level-timer.summary'),
        text('official.t-level-timer.requirements'),
        step('official.t-level-timer.step.1.title', 'official.t-level-timer.step.1.body'),
        step('official.t-level-timer.step.2.title', 'official.t-level-timer.step.2.body'),
        text('official.t-level-timer.gameCheck')
    ),
    't-countdown': lesson(
        text('official.t-countdown.summary'),
        text('official.t-countdown.requirements'),
        step('official.t-countdown.step.1.title', 'official.t-countdown.step.1.body'),
        step('official.t-countdown.step.2.title', 'official.t-countdown.step.2.body'),
        text('official.t-countdown.gameCheck')
    ),
    't-supply-point-ammo': lesson(
        text('official.t-supply-point-ammo.summary'),
        text('official.t-supply-point-ammo.requirements'),
        step('official.t-supply-point-ammo.step.1.title', 'official.t-supply-point-ammo.step.1.body'),
        step('official.t-supply-point-ammo.step.2.title', 'official.t-supply-point-ammo.step.2.body'),
        text('official.t-supply-point-ammo.gameCheck')
    ),
    't-supply-point-health': lesson(
        text('official.t-supply-point-health.summary'),
        text('official.t-supply-point-health.requirements'),
        step('official.t-supply-point-health.step.1.title', 'official.t-supply-point-health.step.1.body'),
        step('official.t-supply-point-health.step.2.title', 'official.t-supply-point-health.step.2.body'),
        text('official.t-supply-point-health.gameCheck')
    ),
    't-supply-point-tool': lesson(
        text('official.t-supply-point-tool.summary'),
        text('official.t-supply-point-tool.requirements'),
        step('official.t-supply-point-tool.step.1.title', 'official.t-supply-point-tool.step.1.body'),
        step('official.t-supply-point-tool.step.2.title', 'official.t-supply-point-tool.step.2.body'),
        text('official.t-supply-point-tool.gameCheck')
    ),
    't-heavy-carry-weapon': lesson(
        text('official.t-heavy-carry-weapon.summary'),
        text('official.t-heavy-carry-weapon.requirements'),
        step('official.t-heavy-carry-weapon.step.1.title', 'official.t-heavy-carry-weapon.step.1.body'),
        step('official.t-heavy-carry-weapon.step.2.title', 'official.t-heavy-carry-weapon.step.2.body'),
        text('official.t-heavy-carry-weapon.gameCheck')
    ),
    't-hold-objective-device': lesson(
        text('official.t-hold-objective-device.summary'),
        text('official.t-hold-objective-device.requirements'),
        step('official.t-hold-objective-device.step.1.title', 'official.t-hold-objective-device.step.1.body'),
        step('official.t-hold-objective-device.step.2.title', 'official.t-hold-objective-device.step.2.body'),
        text('official.t-hold-objective-device.gameCheck')
    ),
    't-insert-objective-device': lesson(
        text('official.t-insert-objective-device.summary'),
        text('official.t-insert-objective-device.requirements'),
        step('official.t-insert-objective-device.step.1.title', 'official.t-insert-objective-device.step.1.body'),
        step('official.t-insert-objective-device.step.2.title', 'official.t-insert-objective-device.step.2.body'),
        text('official.t-insert-objective-device.gameCheck')
    ),
    't-carry-item-speed': lesson(
        text('official.t-carry-item-speed.summary'),
        text('official.t-carry-item-speed.requirements'),
        step('official.t-carry-item-speed.step.1.title', 'official.t-carry-item-speed.step.1.body'),
        step('official.t-carry-item-speed.step.2.title', 'official.t-carry-item-speed.step.2.body'),
        text('official.t-carry-item-speed.gameCheck')
    ),
    't-low-health-speed': lesson(
        text('official.t-low-health-speed.summary'),
        text('official.t-low-health-speed.requirements'),
        step('official.t-low-health-speed.step.1.title', 'official.t-low-health-speed.step.1.body'),
        step('official.t-low-health-speed.step.2.title', 'official.t-low-health-speed.step.2.body'),
        text('official.t-low-health-speed.gameCheck')
    ),
    't-melee-hit': lesson(
        text('official.t-melee-hit.summary'),
        text('official.t-melee-hit.requirements'),
        step('official.t-melee-hit.step.1.title', 'official.t-melee-hit.step.1.body'),
        step('official.t-melee-hit.step.2.title', 'official.t-melee-hit.step.2.body'),
        text('official.t-melee-hit.gameCheck')
    ),
    't-model-text-by-player-language': lesson(
        text('official.t-model-text-by-player-language.summary'),
        text('official.t-model-text-by-player-language.requirements'),
        step('official.t-model-text-by-player-language.step.1.title', 'official.t-model-text-by-player-language.step.1.body'),
        step('official.t-model-text-by-player-language.step.2.title', 'official.t-model-text-by-player-language.step.2.body'),
        text('official.t-model-text-by-player-language.gameCheck')
    ),
    't-projectile': lesson(
        text('official.t-projectile.summary'),
        text('official.t-projectile.requirements'),
        step('official.t-projectile.step.1.title', 'official.t-projectile.step.1.body'),
        step('official.t-projectile.step.2.title', 'official.t-projectile.step.2.body'),
        text('official.t-projectile.gameCheck')
    ),
    't-scan-half-wave': lesson(
        text('official.t-scan-half-wave.summary'),
        text('official.t-scan-half-wave.requirements'),
        step('official.t-scan-half-wave.step.1.title', 'official.t-scan-half-wave.step.1.body'),
        step('official.t-scan-half-wave.step.2.title', 'official.t-scan-half-wave.step.2.body'),
        text('official.t-scan-half-wave.gameCheck')
    ),
    't-single-scan-door': lesson(
        text('official.t-single-scan-door.summary'),
        text('official.t-single-scan-door.requirements'),
        step('official.t-single-scan-door.step.1.title', 'official.t-single-scan-door.step.1.body'),
        step('official.t-single-scan-door.step.2.title', 'official.t-single-scan-door.step.2.body'),
        text('official.t-single-scan-door.gameCheck')
    ),
    't-scout': lesson(
        text('official.t-scout.summary'),
        text('official.t-scout.requirements'),
        step('official.t-scout.step.1.title', 'official.t-scout.step.1.body'),
        step('official.t-scout.step.2.title', 'official.t-scout.step.2.body'),
        text('official.t-scout.gameCheck')
    ),
    't-self-revive': lesson(
        text('official.t-self-revive.summary'),
        text('official.t-self-revive.requirements'),
        step('official.t-self-revive.step.1.title', 'official.t-self-revive.step.1.body'),
        step('official.t-self-revive.step.2.title', 'official.t-self-revive.step.2.body'),
        text('official.t-self-revive.gameCheck')
    ),
    't-siphon-field': lesson(
        text('official.t-siphon-field.summary'),
        text('official.t-siphon-field.requirements'),
        step('official.t-siphon-field.step.1.title', 'official.t-siphon-field.step.1.body'),
        step('official.t-siphon-field.step.2.title', 'official.t-siphon-field.step.2.body'),
        text('official.t-siphon-field.gameCheck')
    ),
    't-supply-heal': lesson(
        text('official.t-supply-heal.summary'),
        text('official.t-supply-heal.requirements'),
        step('official.t-supply-heal.step.1.title', 'official.t-supply-heal.step.1.body'),
        step('official.t-supply-heal.step.2.title', 'official.t-supply-heal.step.2.body'),
        text('official.t-supply-heal.gameCheck')
    ),
    't-triage-beacon': lesson(
        text('official.t-triage-beacon.summary'),
        text('official.t-triage-beacon.requirements'),
        step('official.t-triage-beacon.step.1.title', 'official.t-triage-beacon.step.1.body'),
        step('official.t-triage-beacon.step.2.title', 'official.t-triage-beacon.step.2.body'),
        text('official.t-triage-beacon.gameCheck')
    ),
    't-wall-pierce': lesson(
        text('official.t-wall-pierce.summary'),
        text('official.t-wall-pierce.requirements'),
        step('official.t-wall-pierce.step.1.title', 'official.t-wall-pierce.step.1.body'),
        step('official.t-wall-pierce.step.2.title', 'official.t-wall-pierce.step.2.body'),
        text('official.t-wall-pierce.gameCheck')
    ),
    't-wave-survival': lesson(
        text('official.t-wave-survival.summary'),
        text('official.t-wave-survival.requirements'),
        step('official.t-wave-survival.step.1.title', 'official.t-wave-survival.step.1.body'),
        step('official.t-wave-survival.step.2.title', 'official.t-wave-survival.step.2.body'),
        text('official.t-wave-survival.gameCheck')
    ),
    't-weapon-accelerate': lesson(
        text('official.t-weapon-accelerate.summary'),
        text('official.t-weapon-accelerate.requirements'),
        step('official.t-weapon-accelerate.step.1.title', 'official.t-weapon-accelerate.step.1.body'),
        step('official.t-weapon-accelerate.step.2.title', 'official.t-weapon-accelerate.step.2.body'),
        text('official.t-weapon-accelerate.gameCheck')
    ),
    't-weapon-auto-refill': lesson(
        text('official.t-weapon-auto-refill.summary'),
        text('official.t-weapon-auto-refill.requirements'),
        step('official.t-weapon-auto-refill.step.1.title', 'official.t-weapon-auto-refill.step.1.body'),
        step('official.t-weapon-auto-refill.step.2.title', 'official.t-weapon-auto-refill.step.2.body'),
        text('official.t-weapon-auto-refill.gameCheck')
    ),
    't-weapon-backstab': lesson(
        text('official.t-weapon-backstab.summary'),
        text('official.t-weapon-backstab.requirements'),
        step('official.t-weapon-backstab.step.1.title', 'official.t-weapon-backstab.step.1.body'),
        step('official.t-weapon-backstab.step.2.title', 'official.t-weapon-backstab.step.2.body'),
        text('official.t-weapon-backstab.gameCheck')
    ),
    't-weapon-dot': lesson(
        text('official.t-weapon-dot.summary'),
        text('official.t-weapon-dot.requirements'),
        step('official.t-weapon-dot.step.1.title', 'official.t-weapon-dot.step.1.body'),
        step('official.t-weapon-dot.step.2.title', 'official.t-weapon-dot.step.2.body'),
        text('official.t-weapon-dot.gameCheck')
    ),
    't-weapon-kill-heal': lesson(
        text('official.t-weapon-kill-heal.summary'),
        text('official.t-weapon-kill-heal.requirements'),
        step('official.t-weapon-kill-heal.step.1.title', 'official.t-weapon-kill-heal.step.1.body'),
        step('official.t-weapon-kill-heal.step.2.title', 'official.t-weapon-kill-heal.step.2.body'),
        text('official.t-weapon-kill-heal.gameCheck')
    ),
    't-weapon-kill': lesson(
        text('official.t-weapon-kill.summary'),
        text('official.t-weapon-kill.requirements'),
        step('official.t-weapon-kill.step.1.title', 'official.t-weapon-kill.step.1.body'),
        step('official.t-weapon-kill.step.2.title', 'official.t-weapon-kill.step.2.body'),
        text('official.t-weapon-kill.gameCheck')
    ),
    't-weapon-shrapnel': lesson(
        text('official.t-weapon-shrapnel.summary'),
        text('official.t-weapon-shrapnel.requirements'),
        step('official.t-weapon-shrapnel.step.1.title', 'official.t-weapon-shrapnel.step.1.body'),
        step('official.t-weapon-shrapnel.step.2.title', 'official.t-weapon-shrapnel.step.2.body'),
        text('official.t-weapon-shrapnel.gameCheck')
    ),
    't-zone-all-players': lesson(
        text('official.t-zone-all-players.summary'),
        text('official.t-zone-all-players.requirements'),
        step('official.t-zone-all-players.step.1.title', 'official.t-zone-all-players.step.1.body'),
        step('official.t-zone-all-players.step.2.title', 'official.t-zone-all-players.step.2.body'),
        text('official.t-zone-all-players.gameCheck')
    ),
    't-zone-carry': lesson(
        text('official.t-zone-carry.summary'),
        text('official.t-zone-carry.requirements'),
        step('official.t-zone-carry.step.1.title', 'official.t-zone-carry.step.1.body'),
        step('official.t-zone-carry.step.2.title', 'official.t-zone-carry.step.2.body'),
        text('official.t-zone-carry.gameCheck')
    ),
    't-zone-from-nth': lesson(
        text('official.t-zone-from-nth.summary'),
        text('official.t-zone-from-nth.requirements'),
        step('official.t-zone-from-nth.step.1.title', 'official.t-zone-from-nth.step.1.body'),
        step('official.t-zone-from-nth.step.2.title', 'official.t-zone-from-nth.step.2.body'),
        text('official.t-zone-from-nth.gameCheck')
    ),
    't-zone-nth': lesson(
        text('official.t-zone-nth.summary'),
        text('official.t-zone-nth.requirements'),
        step('official.t-zone-nth.step.1.title', 'official.t-zone-nth.step.1.body'),
        step('official.t-zone-nth.step.2.title', 'official.t-zone-nth.step.2.body'),
        text('official.t-zone-nth.gameCheck')
    ),
    't-resource-station': lesson(
        text('official.t-resource-station.summary'),
        text('official.t-resource-station.requirements'),
        step('official.t-resource-station.step.1.title', 'official.t-resource-station.step.1.body'),
        step('official.t-resource-station.step.2.title', 'official.t-resource-station.step.2.body'),
        text('official.t-resource-station.gameCheck')
    ),
    't-multi-scan': lesson(
        text('official.t-multi-scan.summary'),
        text('official.t-multi-scan.requirements'),
        step('official.t-multi-scan.step.1.title', 'official.t-multi-scan.step.1.body'),
        step('official.t-multi-scan.step.2.title', 'official.t-multi-scan.step.2.body'),
        text('official.t-multi-scan.gameCheck')
    ),
    't-multi-scan-carry': lesson(
        text('official.t-multi-scan-carry.summary'),
        text('official.t-multi-scan-carry.requirements'),
        step('official.t-multi-scan-carry.step.1.title', 'official.t-multi-scan-carry.step.1.body'),
        step('official.t-multi-scan-carry.step.2.title', 'official.t-multi-scan-carry.step.2.body'),
        text('official.t-multi-scan-carry.gameCheck')
    ),
    't-timed-terminal-sequence': lesson(
        text('official.t-timed-terminal-sequence.summary'),
        text('official.t-timed-terminal-sequence.requirements'),
        step('official.t-timed-terminal-sequence.step.1.title', 'official.t-timed-terminal-sequence.step.1.body'),
        step('official.t-timed-terminal-sequence.step.2.title', 'official.t-timed-terminal-sequence.step.2.body'),
        text('official.t-timed-terminal-sequence.gameCheck')
    ),
    't-laser-room': lesson(
        text('official.t-laser-room.summary'),
        text('official.t-laser-room.requirements'),
        step('official.t-laser-room.step.1.title', 'official.t-laser-room.step.1.body'),
        step('official.t-laser-room.step.2.title', 'official.t-laser-room.step.2.body'),
        text('official.t-laser-room.gameCheck')
    ),
    't-oxygen': lesson(
        text('official.t-oxygen.summary'),
        text('official.t-oxygen.requirements'),
        step('official.t-oxygen.step.1.title', 'official.t-oxygen.step.1.body'),
        step('official.t-oxygen.step.2.title', 'official.t-oxygen.step.2.body'),
        text('official.t-oxygen.gameCheck')
    ),
    't-team-damage-timer': lesson(
        text('official.t-team-damage-timer.summary'),
        text('official.t-team-damage-timer.requirements'),
        step('official.t-team-damage-timer.step.1.title', 'official.t-team-damage-timer.step.1.body'),
        step('official.t-team-damage-timer.step.2.title', 'official.t-team-damage-timer.step.2.body'),
        text('official.t-team-damage-timer.gameCheck')
    ),
    't-door-chain-door': lesson(
        text('official.t-door-chain-door.summary'),
        text('official.t-door-chain-door.requirements'),
        step('official.t-door-chain-door.step.1.title', 'official.t-door-chain-door.step.1.body'),
        step('official.t-door-chain-door.step.2.title', 'official.t-door-chain-door.step.2.body'),
        text('official.t-door-chain-door.gameCheck')
    ),
    't-door-chain-terminal': lesson(
        text('official.t-door-chain-terminal.summary'),
        text('official.t-door-chain-terminal.requirements'),
        step('official.t-door-chain-terminal.step.1.title', 'official.t-door-chain-terminal.step.1.body'),
        step('official.t-door-chain-terminal.step.2.title', 'official.t-door-chain-terminal.step.2.body'),
        text('official.t-door-chain-terminal.gameCheck')
    ),
    't-time-bomb-door': lesson(
        text('official.t-time-bomb-door.summary'),
        text('official.t-time-bomb-door.requirements'),
        step('official.t-time-bomb-door.step.1.title', 'official.t-time-bomb-door.step.1.body'),
        step('official.t-time-bomb-door.step.2.title', 'official.t-time-bomb-door.step.2.body'),
        text('official.t-time-bomb-door.gameCheck')
    ),
    't-time-bomb-terminal': lesson(
        text('official.t-time-bomb-terminal.summary'),
        text('official.t-time-bomb-terminal.requirements'),
        step('official.t-time-bomb-terminal.step.1.title', 'official.t-time-bomb-terminal.step.1.body'),
        step('official.t-time-bomb-terminal.step.2.title', 'official.t-time-bomb-terminal.step.2.body'),
        text('official.t-time-bomb-terminal.gameCheck')
    ),
    't-two-button-press': lesson(
        text('official.t-two-button-press.summary'),
        text('official.t-two-button-press.requirements'),
        step('official.t-two-button-press.step.1.title', 'official.t-two-button-press.step.1.body'),
        step('official.t-two-button-press.step.2.title', 'official.t-two-button-press.step.2.body'),
        text('official.t-two-button-press.gameCheck')
    ),
    't-two-button-logic': lesson(
        text('official.t-two-button-logic.summary'),
        text('official.t-two-button-logic.requirements'),
        step('official.t-two-button-logic.step.1.title', 'official.t-two-button-logic.step.1.body'),
        step('official.t-two-button-logic.step.2.title', 'official.t-two-button-logic.step.2.body'),
        text('official.t-two-button-logic.gameCheck')
    ),
    't-mech-door-open': lesson(
        text('official.t-mech-door-open.summary'),
        text('official.t-mech-door-open.requirements'),
        step('official.t-mech-door-open.step.1.title', 'official.t-mech-door-open.step.1.body'),
        step('official.t-mech-door-open.step.2.title', 'official.t-mech-door-open.step.2.body'),
        text('official.t-mech-door-open.gameCheck')
    ),
    't-sequence-device': lesson(
        text('official.t-sequence-device.summary'),
        text('official.t-sequence-device.requirements'),
        step('official.t-sequence-device.step.1.title', 'official.t-sequence-device.step.1.body'),
        step('official.t-sequence-device.step.2.title', 'official.t-sequence-device.step.2.body'),
        text('official.t-sequence-device.gameCheck')
    ),
    't-sequence-logic': lesson(
        text('official.t-sequence-logic.summary'),
        text('official.t-sequence-logic.requirements'),
        step('official.t-sequence-logic.step.1.title', 'official.t-sequence-logic.step.1.body'),
        step('official.t-sequence-logic.step.2.title', 'official.t-sequence-logic.step.2.body'),
        text('official.t-sequence-logic.gameCheck')
    ),
    't-sequence-alarm': lesson(
        text('official.t-sequence-alarm.summary'),
        text('official.t-sequence-alarm.requirements'),
        step('official.t-sequence-alarm.step.1.title', 'official.t-sequence-alarm.step.1.body'),
        step('official.t-sequence-alarm.step.2.title', 'official.t-sequence-alarm.step.2.body'),
        text('official.t-sequence-alarm.gameCheck')
    ),
    't-counter-tally': lesson(
        text('official.t-counter-tally.summary'),
        text('official.t-counter-tally.requirements'),
        step('official.t-counter-tally.step.1.title', 'official.t-counter-tally.step.1.body'),
        step('official.t-counter-tally.step.2.title', 'official.t-counter-tally.step.2.body'),
        text('official.t-counter-tally.gameCheck')
    ),
    't-counter-kills': lesson(
        text('official.t-counter-kills.summary'),
        text('official.t-counter-kills.requirements'),
        step('official.t-counter-kills.step.1.title', 'official.t-counter-kills.step.1.body'),
        step('official.t-counter-kills.step.2.title', 'official.t-counter-kills.step.2.body'),
        text('official.t-counter-kills.gameCheck')
    ),
    't-counter-kills-any': lesson(
        text('official.t-counter-kills-any.summary'),
        text('official.t-counter-kills-any.requirements'),
        step('official.t-counter-kills-any.step.1.title', 'official.t-counter-kills-any.step.1.body'),
        step('official.t-counter-kills-any.step.2.title', 'official.t-counter-kills-any.step.2.body'),
        text('official.t-counter-kills-any.gameCheck')
    ),
    't-counter-cells': lesson(
        text('official.t-counter-cells.summary'),
        text('official.t-counter-cells.requirements'),
        step('official.t-counter-cells.step.1.title', 'official.t-counter-cells.step.1.body'),
        step('official.t-counter-cells.step.2.title', 'official.t-counter-cells.step.2.body'),
        text('official.t-counter-cells.gameCheck')
    ),
    't-counter-items': lesson(
        text('official.t-counter-items.summary'),
        text('official.t-counter-items.requirements'),
        step('official.t-counter-items.step.1.title', 'official.t-counter-items.step.1.body'),
        step('official.t-counter-items.step.2.title', 'official.t-counter-items.step.2.body'),
        text('official.t-counter-items.gameCheck')
    ),
    't-counter-scans': lesson(
        text('official.t-counter-scans.summary'),
        text('official.t-counter-scans.requirements'),
        step('official.t-counter-scans.step.1.title', 'official.t-counter-scans.step.1.body'),
        step('official.t-counter-scans.step.2.title', 'official.t-counter-scans.step.2.body'),
        text('official.t-counter-scans.gameCheck')
    ),
    't-fog-rise': lesson(
        text('official.t-fog-rise.summary'),
        text('official.t-fog-rise.requirements'),
        step('official.t-fog-rise.step.1.title', 'official.t-fog-rise.step.1.body'),
        step('official.t-fog-rise.step.2.title', 'official.t-fog-rise.step.2.body'),
        text('official.t-fog-rise.gameCheck')
    ),
    't-command-expire': lesson(
        text('official.t-command-expire.summary'),
        text('official.t-command-expire.requirements'),
        step('official.t-command-expire.step.1.title', 'official.t-command-expire.step.1.body'),
        step('official.t-command-expire.step.2.title', 'official.t-command-expire.step.2.body'),
        text('official.t-command-expire.gameCheck')
    ),
    't-last-stand': lesson(
        text('official.t-last-stand.summary'),
        text('official.t-last-stand.requirements'),
        step('official.t-last-stand.step.1.title', 'official.t-last-stand.step.1.body'),
        step('official.t-last-stand.step.2.title', 'official.t-last-stand.step.2.body'),
        text('official.t-last-stand.gameCheck')
    ),
    't-mech-terminal-command': lesson(
        text('official.t-mech-terminal-command.summary'),
        text('official.t-mech-terminal-command.requirements'),
        step('official.t-mech-terminal-command.step.1.title', 'official.t-mech-terminal-command.step.1.body'),
        step('official.t-mech-terminal-command.step.2.title', 'official.t-mech-terminal-command.step.2.body'),
        text('official.t-mech-terminal-command.gameCheck')
    ),
    't-mech-wave': lesson(
        text('official.t-mech-wave.summary'),
        text('official.t-mech-wave.requirements'),
        step('official.t-mech-wave.step.1.title', 'official.t-mech-wave.step.1.body'),
        step('official.t-mech-wave.step.2.title', 'official.t-mech-wave.step.2.body'),
        text('official.t-mech-wave.gameCheck')
    ),
    't-mech-close': lesson(
        text('official.t-mech-close.summary'),
        text('official.t-mech-close.requirements'),
        step('official.t-mech-close.step.1.title', 'official.t-mech-close.step.1.body'),
        step('official.t-mech-close.step.2.title', 'official.t-mech-close.step.2.body'),
        text('official.t-mech-close.gameCheck')
    ),
    't-mech-countdown': lesson(
        text('official.t-mech-countdown.summary'),
        text('official.t-mech-countdown.requirements'),
        step('official.t-mech-countdown.step.1.title', 'official.t-mech-countdown.step.1.body'),
        step('official.t-mech-countdown.step.2.title', 'official.t-mech-countdown.step.2.body'),
        text('official.t-mech-countdown.gameCheck')
    ),
    't-dimension-countdown-command': lesson(
        text('official.t-dimension-countdown-command.summary'),
        text('official.t-dimension-countdown-command.requirements'),
        step('official.t-dimension-countdown-command.step.1.title', 'official.t-dimension-countdown-command.step.1.body'),
        step('official.t-dimension-countdown-command.step.2.title', 'official.t-dimension-countdown-command.step.2.body'),
        text('official.t-dimension-countdown-command.gameCheck')
    ),
    't-dimension-countdown-door': lesson(
        text('official.t-dimension-countdown-door.summary'),
        text('official.t-dimension-countdown-door.requirements'),
        step('official.t-dimension-countdown-door.step.1.title', 'official.t-dimension-countdown-door.step.1.body'),
        step('official.t-dimension-countdown-door.step.2.title', 'official.t-dimension-countdown-door.step.2.body'),
        text('official.t-dimension-countdown-door.gameCheck')
    ),
    't-security-sensor': lesson(
        text('official.t-security-sensor.summary'),
        text('official.t-security-sensor.requirements'),
        step('official.t-security-sensor.step.1.title', 'official.t-security-sensor.step.1.body'),
        step('official.t-security-sensor.step.2.title', 'official.t-security-sensor.step.2.body'),
        text('official.t-security-sensor.gameCheck')
    ),
    't-step-command-register': lesson(
        text('official.t-step-command-register.summary'),
        text('official.t-step-command-register.requirements'),
        step('official.t-step-command-register.step.1.title', 'official.t-step-command-register.step.1.body'),
        step('official.t-step-command-register.step.2.title', 'official.t-step-command-register.step.2.body'),
        text('official.t-step-command-register.gameCheck')
    ),
    ...rowLessons(
        'official.mech-step',
        ['door-opened', 'door-scan', 'enemy-killed', 'interaction', 'item-picked', 'terminal-command', 'zone-entered'],
        't-step-'
    ),
    ...rowLessons('official.mech-task-steps', ['door', 'marker', 'start', 'text'], 't-task-steps-'),
    ...rowLessons('official.mech-reactor-wave', ['event-wave', 'wave-note'], 't-reactor-')
});
/** Parts one mechanism places together share its requirements, its two steps and its game check; only the summary is their own. */
function rowLessons(group: string, ids: readonly string[], prefix: string): Record<string, OfficialLesson> {
    const shared = (key: string) => text(`${group}.${key}`);
    return Object.fromEntries(
        ids.map(id => [
            prefix + id,
            lesson(
                text(`official.${prefix}${id}.summary`),
                shared('requirements'),
                step(`${group}.step.1.title`, `${group}.step.1.body`),
                step(`${group}.step.2.title`, `${group}.step.2.body`),
                shared('gameCheck')
            )
        ])
    );
}

// The two timed-dimension countdown parts differ only in their first card (a command or a door).
const dimensionCountdownCards = [
    ['Entry', 'Is', 'Then', 'Remain', 'Round', 'Fill', 'StartRead', 'StartNext', 'StartWrite', 'StartKick'],
    [
        'Tick',
        'HasRound',
        'Current',
        'Same',
        'SameGate',
        'Left',
        'Spent',
        'SpentGate',
        'Show',
        'Less',
        'Count',
        'Wait',
        'Again',
        'Hide',
        'Restored',
        'ResumeRead',
        'ResumeNext',
        'ResumeWrite',
        'ResumeKick'
    ]
] as const;
// These are existing card identities, used only to focus the ordinary editor canvas. They are not
// a second execution order, animation format, or alternate graph. Validate against the passed example.
const lessonCards: Readonly<Record<string, readonly [readonly string[], readonly string[]]>> = {
    't-resource-station': [
        ['Hold', 'Cool', 'Cooling', 'Idle', 'Left', 'Read', 'HasLeft', 'Gate', 'Spend', 'Write', 'Main', 'Special', 'Tool', 'Heal'],
        ['Empty', 'Last', 'Say', 'Off', 'Busy', 'Pause', 'Wait', 'Resume', 'Ready']
    ],
    't-multi-scan': [
        ['Started', 'Pulse', 'Circle', 'Members', 'Inside', 'Count', 'Enough', 'EnoughGate'],
        ['Step', 'WriteRun', 'ShowRun', 'Full', 'FullGate', 'WriteDone', 'Finished']
    ],
    't-multi-scan-carry': [
        ['Started', 'Pulse', 'Circle', 'Members', 'Inside', 'Count', 'Enough', 'EnoughGate'],
        ['Each', 'Carried', 'Holding', 'MarkCarry', 'ReadCarry', 'CarryGate', 'ShowNoItem']
    ],
    't-timed-terminal-sequence': [
        ['Total', 'Seconds', 'Next', 'Pool', 'Pick', 'ShowTime'],
        ['Penalty', 'Won', 'Failed', 'HideFail', 'SayFail']
    ],
    't-laser-room': [
        ['Hit', 'Damage', 'Grace', 'SetImmune', 'ClearImmune'],
        ['TurnOn', 'StateOn', 'MoveOn', 'TurnOff', 'StateOff', 'MoveOff']
    ],
    't-oxygen': [
        ['Oxygen', 'Drain', 'WriteDrain', 'ShowDrain', 'Low', 'Choke', 'OutAdd'],
        ['Fog', 'FogA', 'FogB', 'Counted', 'CountedGate']
    ],
    't-supply-point-ammo': [
        ['Hold', 'Left', 'Read', 'HasLeft', 'Gate', 'Main', 'Special'],
        ['Spend', 'Write', 'Empty', 'Last', 'Say', 'Off']
    ],
    't-supply-point-health': [
        ['Hold', 'Left', 'Read', 'HasLeft', 'Gate', 'Heal'],
        ['Spend', 'Write', 'Empty', 'Last', 'Say', 'Off']
    ],
    't-supply-point-tool': [
        ['Hold', 'Left', 'Read', 'HasLeft', 'Gate', 'Tool'],
        ['Spend', 'Write', 'Empty', 'Last', 'Say', 'Off']
    ],
    't-hold-objective-device': [
        ['Hold', 'Once', 'Off'],
        ['Tally', 'Counter', 'Read', 'Bump', 'Written', 'Again', 'Reached', 'Line', 'List', 'Gate', 'First', 'Complete']
    ],
    't-insert-objective-device': [
        ['Cell', 'Inserted', 'Once'],
        ['Tally', 'Counter', 'Read', 'Bump', 'Written', 'Again', 'Reached', 'Line', 'List', 'Gate', 'First', 'Complete']
    ],
    't-carry-item-speed': [
        ['Changed', 'Steps', 'Slot', 'Previous', 'Kept', 'Undo'],
        ['Count', 'Holds', 'Gate', 'Speed', 'Keep']
    ],
    't-heavy-carry-weapon': [
        ['Fire', 'Count', 'Holds', 'Holding'],
        ['Rounds', 'Read', 'HasRounds', 'Loaded', 'Aim', 'Shot', 'Spend', 'Write']
    ],
    't-alarm-door': [
        ['Door', 'Start', 'Save', 'AlarmName'],
        ['Unlocked', 'KeyGate', 'Read', 'Present', 'Stop']
    ],
    't-alarm-downgrade': [
        ['Lower', 'Door', 'Replace', 'Players', 'Notice'],
        ['Restore', 'Back']
    ],
    't-alarm-term': [
        ['Terminal', 'Match', 'Gate', 'AlarmName'],
        ['Read', 'Alert', 'Stop', 'Print', 'Announce']
    ],
    't-ammo-station': [
        ['Placed', 'Tick'],
        ['TurretAt', 'Near', 'Team', 'Each', 'Give']
    ],
    't-auto-aim': [
        ['Look', 'Foes', 'Cone', 'Order', 'One'],
        ['Each', 'Where', 'Seen', 'See', 'Lock']
    ],
    't-big-pickup-risk': [
        ['Changed', 'Presence', 'ReadOnPresent', 'NextRound', 'WriteRound', 'Pulse'],
        ['WriteOnDrop', 'ReadInPulse', 'PulseCheck', 'PulseGate', 'Damage', 'Stop']
    ],
    't-boss': [
        ['Spawned', 'BossType', 'TypeGate', 'Mark', 'Watch', 'Health', 'Fraction', 'Half', 'StopWatch'],
        ['Died', 'ReadMark', 'MarkGate', 'PlayersDeath', 'Cleared']
    ],
    't-burst-mine': [
        ['Warmup', 'Repeat', 'Damage', 'Gap', 'FinalDamage'],
        ['Deploy', 'Actor', 'ToolPosition', 'Area', 'Hostiles']
    ],
    't-clear-zone': [
        ['Event', 'Zone'],
        ['Zone', 'KnownZone', 'Enemies', 'InZone', 'Clear']
    ],
    't-consumable-area': [
        ['Team', 'Position', 'Nearby', 'Allies'],
        ['Use', 'Heal', 'Allies']
    ],
    't-consumable-teammate': [
        ['Use', 'Team', 'Allies', 'Closest'],
        ['Allies', 'Closest', 'Heal']
    ],
    't-consumable-throw': [
        ['Use', 'Aim', 'Launch'],
        ['Use', 'Launch']
    ],
    't-death-scream': [
        ['Death', 'Where', 'Foes', 'Near'],
        ['Death', 'Near', 'Wake']
    ],
    't-deploy-blast': [
        ['Deploy', 'Delay', 'Damage', 'ToolPosition', 'Area'],
        ['Actor', 'Enemies', 'Hostiles', 'Damage']
    ],
    't-emp-enemy': [
        ['Ability', 'Where', 'Players', 'Near'],
        ['Ability', 'Pulse']
    ],
    't-emp-pulse': [['Alarm', 'Players', 'Pulse'], ['Pulse']],
    't-emp-zone': [
        ['Enter', 'PlayersIn', 'Entering', 'Disable'],
        ['Leave', 'PlayersOut', 'Leaving', 'Restore', 'Disable']
    ],
    't-enemy-attack-bleed': [
        ['Hit', 'Self', 'Mine', 'Kind', 'Victim', 'Bleed'],
        ['Hit', 'Last', 'Next', 'Mark', 'Tick', 'Latest', 'Stack', 'Stop']
    ],
    't-enemy-attack-explosion': [
        ['Hit', 'Mine', 'NearPlayers', 'PlayerFall', 'PlayerAmount', 'HurtPlayer'],
        ['Others', 'NearEnemies', 'EnemyAmount', 'HurtEnemy', 'Suicide', 'Die', 'Noise', 'Light']
    ],
    't-enemy-attack-infection': [
        ['Hit', 'Self', 'Mine', 'Victim', 'Infect'],
        ['UseMelee', 'UseTentacle', 'UseProjectile', 'AnyKind', 'Infect']
    ],
    't-enemy-attack-knockback': [['Hit', 'From', 'To', 'Away', 'Push'], ['Push']],
    't-enemy-damaged-regeneration': [
        ['Hurt', 'Mine', 'Wait', 'Pulse', 'Cap', 'Heal'],
        ['Last', 'Next', 'Mark', 'Latest', 'Stop']
    ],
    't-enemy-door-breaker': [
        ['Hit', 'Attacker', 'Mine', 'Who'],
        ['Phase', 'Hitting', 'Smash']
    ],
    't-enemy-drain-stamina': [['Hit', 'Mine', 'Victim', 'Drain'], ['Drain']],
    't-enemy-event': [
        ['Death', 'Emit', 'Notice'],
        ['Death', 'Emit']
    ],
    't-enemy-health-lock': [['Spawn', 'Lock'], ['Lock']],
    't-enemy-hit-screen-liquid': [['Hit', 'Mine', 'Victim', 'Splash'], ['Splash']],
    't-enemy-regeneration': [
        ['Spawn', 'Wait', 'Pulse', 'Cap', 'Heal'],
        ['Pulse', 'Room']
    ],
    't-generators': [
        ['cell', 'CountText', 'progress', 'TotalText', 'TotalProgress'],
        ['cell', 'inserted', 'progress', 'TotalProgress']
    ],
    't-glue-mine': [
        ['Boom', 'Near', 'Stick'],
        ['Boom', 'Foes', 'Near', 'Stick']
    ],
    't-difficulty-adaptive': [
        ['MostUp', 'MostDown', 'Highest', 'EasyDamage', 'HardDamage'],
        ['Evaluate', 'Cooldown', 'PlayerDamage']
    ],
    't-difficulty-button': [
        ['Shot', 'WriteBase', 'Tell'],
        ['Closed', 'Vanish']
    ],
    't-difficulty-level': [
        ['Start', 'WriteBase', 'ShowTime'],
        ['Closing', 'HideTime', 'Reloaded']
    ],
    't-difficulty-spawner': [
        ['Zone', 'Main1Spawn', 'Extra2Spawn', 'Extra3Spawn'],
        ['EverySecond', 'Level']
    ],
    't-difficulty-extra-enemies': [
        ['Zone', 'Rows', 'Enemies', 'Counts'],
        ['Begin', 'Level', 'Tier', 'Slot']
    ],
    't-hit-mark': [['Hit', 'Mark'], ['Hit']],
    't-infection-down-penalty': [
        ['Downed', 'Infect'],
        ['Downed', 'Infect']
    ],
    't-infection-spread': [
        ['Threshold', 'Over', 'Pulse', 'Current', 'StillOver'],
        ['Team', 'Position', 'Nearby', 'Allies', 'Infect', 'Alive']
    ],
    't-keycard': [['announce'], ['unlocked', 'still-locked', 'branch', 'team', 'announce']],
    't-killstreak': [
        ['Kill', 'Kind', 'IsEnemy', 'EnemyGate', 'Gun', 'Read', 'Bump', 'Written'],
        ['Full', 'Reward', 'Ammo', 'Voice', 'Reset', 'Started', 'Window', 'RoundWrite', 'Wait', 'SameRound', 'RoundGate', 'Expire']
    ],
    't-elevator-exit-teleport': [['Teleport'], ['Started', 'Players', 'Teleport']],
    't-level-teleport': [['Teleport'], ['Event', 'Players', 'Teleport']],
    't-level-timer': [
        ['Start', 'Timer', 'Done'],
        ['Players', 'Done']
    ],
    't-countdown': [
        ['Begin', 'Idle', 'IsIdle', 'IdleGate', 'Go', 'Pulse'],
        ['Pulse', 'Phase', 'RunGate', 'Left', 'WriteLeft', 'SpentGate', 'Show', 'HideSpent', 'Finished', 'Abort', 'LiveGate', 'HideAbort']
    ],
    't-low-health-speed': [['Low', 'Boost'], ['Boost']],
    't-melee-hit': [
        ['Damage', 'Equipment', 'Melee', 'Effect'],
        ['Equipment', 'Melee', 'Effect']
    ],
    't-model-text-by-player-language': [
        ['Shot', 'Players', 'Each'],
        ['Language', 'Model', 'Show']
    ],
    't-projectile': [
        ['Equip', 'Rule'],
        ['Shot', 'Look', 'Launch']
    ],
    't-scan-half-wave': [
        ['Scan', 'Reached'],
        ['Reached', 'Gate', 'Once', 'Wave']
    ],
    't-single-scan-door': [
        ['DoorScan', 'Completed'],
        ['DoorScan', 'Completed', 'Gate', 'Players', 'Announce']
    ],
    't-scout': [
        ['Scream', 'Where', 'Enemies', 'Around', 'Mark'],
        ['Scream', 'Steps', 'Mark']
    ],
    't-self-revive': [
        ['Downed', 'FallWrite', 'Count', 'Enough', 'Eligible', 'Wait'],
        ['SameFall', 'FallGate', 'StillEnough', 'Spend', 'SpendOutcome', 'GetUp', 'NoItem']
    ],
    't-siphon-field': [
        ['Interval', 'Sequence', 'Damage', 'HealOwner'],
        ['Deploy', 'Actor', 'Hostiles', 'ToolPosition', 'Area']
    ],
    't-supply-heal': [
        ['Use', 'HealUser'],
        ['Use', 'HealUser']
    ],
    't-triage-beacon': [
        ['Interval', 'Health', 'Hurt', 'Branch'],
        ['Actor', 'HealAllies', 'Damage', 'ToolPosition', 'Area', 'Hostiles']
    ],
    't-wall-pierce': [['Equip', 'Rule'], ['Rule']],
    't-wave-survival': [
        ['Cleared', 'Start'],
        ['Read', 'More', 'Gate', 'Increment', 'Count', 'Rest', 'Start']
    ],
    't-weapon-accelerate': [['Shot', 'Speed'], ['Speed']],
    't-weapon-auto-refill': [
        ['Shot', 'Wait', 'Ammo', 'Fill'],
        ['Ammo', 'Fill']
    ],
    't-weapon-backstab': [
        ['Back', 'Gate', 'Stagger'],
        ['Hit', 'Target', 'Context', 'Back']
    ],
    't-weapon-dot': [
        ['Loop', 'Damage'],
        ['Shot', 'Shooter', 'Target', 'Enemies', 'SameTarget', 'Hostile']
    ],
    't-weapon-kill-heal': [
        ['Kill', 'Equipment'],
        ['Owner', 'Holder', 'OwnerPlayer', 'Heal']
    ],
    't-weapon-kill': [
        ['Kill', 'Equipment'],
        ['Equipment', 'Effect']
    ],
    't-weapon-shrapnel': [
        ['Aim', 'Fragments'],
        ['Shot', 'Shooter', 'Point', 'Fragments']
    ],
    't-zone-all-players': [
        ['Alive', 'Members', 'Inside', 'CountInside', 'CountAlive', 'AllIn'],
        ['Enter', 'AllIn', 'Gate', 'Say']
    ],
    't-zone-carry': [
        ['Enter', 'Players', 'Each', 'IsWalker', 'Gate'],
        ['Carried', 'Holding', 'Say']
    ],
    't-zone-from-nth': [
        ['Early', 'Nth'],
        ['Early', 'Nth', 'Warn', 'Fire']
    ],
    't-zone-nth': [
        ['Early', 'Nth'],
        ['Early', 'Nth', 'Warn', 'Fire']
    ],
    't-team-damage-timer': [
        ['Started', 'Pulse', 'Hit'],
        ['Team', 'Alive', 'Hit']
    ],
    't-door-chain-door': [['DoorOpen', 'Opened', 'Gate'], ['Tell']],
    't-door-chain-terminal': [
        ['Heard', 'ReadStage', 'NotStarted', 'StartGate', 'MarkFirst', 'StartWait', 'Wait1', 'Wave', 'MarkSecond', 'Enter2', 'Wait2', 'Wave2', 'MarkDone'],
        [
            'Restored',
            'ResumeWait',
            'Go',
            'ReadGo',
            'WasFirst',
            'FirstGate',
            'WasSecond',
            'SecondGate',
            'Terminal',
            'CommandMatch',
            'CommandGate',
            'CancelMessage',
            'EndNote',
            'MarkCancelled',
            'EndNote2',
            'MarkCancelled2'
        ]
    ],
    't-time-bomb-door': [['Opened', 'IsOpen', 'Armed'], ['Tell']],
    't-time-bomb-terminal': [
        ['Heard', 'Idle', 'IsIdle', 'IdleGate', 'Arm', 'SetLeft', 'StartFuse', 'Restored', 'ResumeFuse', 'Go', 'ReadGo', 'GoGate', 'Tick'],
        [
            'DefusedRead',
            'Live',
            'After',
            'ReadLeft',
            'LastGate',
            'Boom',
            'Count',
            'Warn',
            'Defuse',
            'Match',
            'Defused',
            'State',
            'CountingGate',
            'Mark',
            'Confirm',
            'NotCounting'
        ]
    ],
    't-two-button-press': [
        ['Hold', 'Write', 'Notify'],
        ['Window', 'Clear']
    ],
    't-two-button-logic': [
        ['Check', 'ReadA', 'GateA'],
        ['ReadB', 'GateB', 'Open', 'Opened']
    ],
    't-mech-door-open': [['Door'], ['Open', 'Unlock', 'Swing']],
    't-sequence-device': [
        ['Hold', 'Read', 'Next', 'IsNext', 'Gate'],
        ['Write', 'Lit', 'IsLast', 'LastGate', 'Done', 'Advanced', 'Ahead', 'Miss']
    ],
    't-sequence-logic': [
        ['IsWave', 'Wave', 'IsReset', 'Zero'],
        ['Finish', 'DoneTell', 'Finished', 'Open']
    ],
    't-sequence-alarm': [
        ['Step', 'Read', 'Running', 'Stop', 'Start', 'Save'],
        ['Finish', 'ReadEnd', 'RunningEnd', 'StopEnd']
    ],
    't-counter-tally': [
        ['Reached', 'Text'],
        ['Gate', 'First', 'DoneTell', 'Report', 'Open']
    ],
    't-counter-kills': [['Match'], ['Killed', 'Each', 'Gate', 'Count']],
    't-counter-kills-any': [['Enemy'], ['Killed', 'Each', 'Count']],
    't-counter-cells': [['Cell'], ['Read', 'Fresh', 'Mark', 'Count']],
    't-counter-items': [['Pick'], ['Read', 'Fresh', 'Mark', 'Count']],
    't-counter-scans': [
        ['Scan', 'Solved'],
        ['Read', 'Fresh', 'Mark', 'Count']
    ],
    't-fog-rise': [
        ['Zone', 'Pulse', 'Pick'],
        ['Lower', 'Down', 'Floor', 'Stop', 'Halt']
    ],
    't-command-expire': [
        ['Opened', 'Where'],
        ['IsOpen', 'Gate', 'First', 'Drop']
    ],
    't-last-stand': [
        ['Start', 'Flood'],
        ['First', 'Rule', 'Tell']
    ],
    't-mech-terminal-command': [
        ['Begin', 'Where', 'Register'],
        ['Terminal', 'Match', 'Gate', 'Fire', 'Print', 'Hide', 'Close', 'HideClosed']
    ],
    't-mech-wave': [['Receive'], ['Start']],
    't-mech-close': [['Receive'], ['Done']],
    't-mech-countdown': [
        ['Begin', 'Fill', 'Tick', 'HasRound', 'Current', 'Same', 'SameGate', 'Left', 'Show', 'Count', 'Wait', 'Again'],
        ['Extend', 'HasSeconds', 'Before', 'Running', 'More', 'Added', 'Restored', 'Expired', 'FailGate', 'Fail']
    ],
    't-dimension-countdown-command': dimensionCountdownCards,
    't-dimension-countdown-door': dimensionCountdownCards,
    't-security-sensor': [
        ['Entered', 'Here', 'Kind', 'Player', 'Counts', 'CountsGate', 'ReadArmed', 'Disarm', 'Sleep', 'Trip'],
        ['OnceGate', 'Cooldown', 'Shutdown', 'MarkOff', 'AllOff', 'Restored', 'ReadyGate', 'Reset', 'Spent']
    ],
    't-step-door-opened': [
        ['When', 'IsOpen', 'Opened', 'Read', 'Next', 'IsTurn', 'Turn'],
        ['Write', 'Done']
    ],
    't-step-door-scan': [
        ['When', 'IsDone', 'Scanned', 'Read', 'Next', 'IsTurn', 'Turn'],
        ['Write', 'Done']
    ],
    't-step-enemy-killed': [
        ['When', 'Read', 'Next', 'IsTurn', 'Turn'],
        ['Write', 'Done']
    ],
    't-step-interaction': [
        ['When', 'Read', 'Next', 'IsTurn', 'Turn'],
        ['Write', 'Done']
    ],
    't-step-item-picked': [
        ['When', 'Picked', 'Read', 'Next', 'IsTurn', 'Turn'],
        ['Write', 'Done']
    ],
    't-step-terminal-command': [
        ['When', 'IsCommand', 'Typed', 'Read', 'Next', 'IsTurn', 'Turn'],
        ['Write', 'Done']
    ],
    't-step-command-register': [['Begin', 'Where'], ['Register']],
    't-step-zone-entered': [
        ['When', 'Read', 'Next', 'IsTurn', 'Turn'],
        ['Write', 'Done']
    ],
    't-task-steps-door': [
        ['Advanced', 'Read', 'IsStep', 'Due'],
        ['Door', 'Open']
    ],
    't-task-steps-marker': [
        ['Advanced', 'Read', 'IsStep', 'Due'],
        ['Where', 'Show', 'Before', 'IsPast', 'Past', 'Hide']
    ],
    't-task-steps-start': [['Progress'], ['Begin', 'Restored', 'Started', 'Reloaded']],
    't-task-steps-text': [['Advanced', 'Read', 'IsStep', 'Due'], ['List']],
    't-reactor-event-wave': [
        ['Advanced', 'ReadMet', 'IsMet', 'Met'],
        ['ReadWave', 'IsWave', 'OnWave', 'Pulse', 'ReadNow', 'IsStill', 'Still', 'Verify']
    ],
    't-reactor-wave-note': [['Wave'], ['WaveStarted', 'NoteWave', 'Noted', 'Restored', 'Reloaded']]
};

/** One lesson for every actual shipped template, preserving its identity and editable contents. */
export function officialTutorials(templates: readonly ForgeTemplate[]): readonly BehaviorTutorial[] {
    const seen = new Set<string>();
    return templates.map(example => {
        if (seen.has(example.id)) throw Error('Duplicate official template: ' + example.id);
        seen.add(example.id);
        const content = lessons()[example.id];
        if (!content) throw Error('Official template needs a reviewed tutorial: ' + example.id);
        const cards = lessonCards[example.id];
        if (!cards) throw Error('Official tutorial needs reviewed canvas targets: ' + example.id);
        const nodeIds = new Set(example.document.graph.nodes.map(node => node.id));
        for (const id of cards.flat()) if (!nodeIds.has(id)) throw Error('Official tutorial targets a missing card: ' + example.id + ' / ' + id);
        const separator = text('official.fieldSeparator'),
            quote = text('official.fieldQuote');
        const fields: TutorialText = Object.fromEntries(
            languages
                .filter(row => quote[row.code] !== undefined)
                .map(row => [
                    row.code,
                    example.parameters
                        .map(parameter => quote[row.code]!.replace('{label}', localized(parameter.label, row.code)))
                        .join(separator[row.code] ?? separator.en)
                ])
        );
        const opening = example.parameters.length
            ? {title: text('official.open.fields.title'), body: tutorialFill('official.open.fields.body', {fields})}
            : step('official.open.none.title', 'official.open.none.body');
        return {
            id: 'official-' + example.id,
            category: 'official' as const,
            title: example.label,
            summary: content.summary,
            requirements: content.requirements,
            gameCheck: content.gameCheck,
            example,
            steps: [opening, ...content.steps.map((row, index) => ({...row, nodeIds: cards[index]})), step('official.save.title', 'official.save.body')]
        };
    });
}
