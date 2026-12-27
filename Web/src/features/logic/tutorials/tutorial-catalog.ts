import {forgeTemplates} from '../template-catalog.ts';
import {basicTutorials} from './basic-tutorials.ts';
import {officialTutorials} from './official-tutorials.ts';
import {mechanismTutorials} from './mechanism-tutorials.ts';
import {singlePersonScanDoorTutorial} from './scan-door-tutorial.ts';
import type {BehaviorTutorial} from './tutorial-types.ts';

/** The official section is projected from the same templates the editor opens. */
let loadedTutorials: readonly BehaviorTutorial[] | undefined;
export const behaviorTutorials = (): readonly BehaviorTutorial[] =>
    (loadedTutorials ??= [
        ...basicTutorials(),
        ...officialTutorials(forgeTemplates()),
        singlePersonScanDoorTutorial(),
        ...mechanismTutorials(forgeTemplates())
    ]);
export const findBehaviorTutorial = (id: string | undefined) => (id ? behaviorTutorials().find(tutorial => tutorial.id === id) : undefined);

/** Reading lessons: locale keys, read in the current language. */
export const editorTutorials = [
    {id: 'editor-start', title: 'logicEditorTutorials.get_started', summary: 'logicEditorTutorials.search_the_card_library_for_what'},
    {id: 'editor-connect', title: 'logicEditorTutorials.connect', summary: 'logicEditorTutorials.select_an_output_name_then_an'},
    {id: 'editor-save', title: 'logicEditorTutorials.save_and_export', summary: 'logicEditorTutorials.changes_save_automatically_on_this_device'},
    {
        id: 'editor-composition',
        title: 'logicEditorTutorials.how_a_behavior_is_assembled',
        summary: 'logicEditorTutorials.decide_when_to_start_select_who',
        steps: [
            {title: 'logicEditorTutorials.when_to_start', body: 'logicEditorTutorials.a_trigger_waits_for_something_to'},
            {title: 'logicEditorTutorials.who_or_where_it_affects', body: 'logicEditorTutorials.target_cards_select_the_objects_that'},
            {title: 'logicEditorTutorials.whether_to_continue', body: 'logicEditorTutorials.condition_cards_check_the_situation_and'},
            {title: 'logicEditorTutorials.what_actually_changes', body: 'logicEditorTutorials.action_cards_change_the_selected_objects'}
        ]
    },
    {
        id: 'editor-helpers',
        title: 'logicEditorTutorials.helper_cards_and_basic_cards',
        summary: 'logicEditorTutorials.arrange_steps_calculate_values_read_state',
        steps: [
            {title: 'logicEditorTutorials.arrange_steps', body: 'logicEditorTutorials.flow_cards_control_order_branches_waits'},
            {title: 'logicEditorTutorials.calculate_values', body: 'logicEditorTutorials.calculation_cards_transform_values_and_other'},
            {title: 'logicEditorTutorials.read_and_remember', body: 'logicEditorTutorials.read_cards_inspect_the_current_state'},
            {title: 'logicEditorTutorials.start_with_an_editable_example', body: 'logicEditorTutorials.choose_a_complete_example_from_the'}
        ]
    },
    {
        id: 'editor-outcomes',
        title: 'logicEditorTutorials.read_an_action_s_actual_outcome',
        summary: 'logicEditorTutorials.an_action_reports_success_partial_success',
        steps: [{title: 'logicEditorTutorials.continue_from_the_outcome', body: 'logicEditorTutorials.connect_the_action_s_outcome_to'}]
    }
] as const;
