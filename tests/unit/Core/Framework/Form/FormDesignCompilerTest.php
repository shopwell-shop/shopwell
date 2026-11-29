<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\Form;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Form\Design\ChoiceFormControl;
use Shopwell\Core\Framework\Form\Design\FormControl;
use Shopwell\Core\Framework\Form\Design\FormDesignCatalog;
use Shopwell\Core\Framework\Form\Design\FormDesignCompiler;
use Shopwell\Core\Framework\Form\Design\FormVisibilityCompiler;
use Shopwell\Core\Framework\Form\FormAnswers;
use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(FormDesignCompiler::class)]
#[CoversClass(FormVisibilityCompiler::class)]
#[CoversClass(FormAnswers::class)]
class FormDesignCompilerTest extends TestCase
{
    public function testExtensionFieldUsesRegisteredSchemaAndKeepsItsKey(): void
    {
        $control = new FormControl('travel:city@1', 'travel.city', 'regular-globe', ['type' => 'string', 'enum' => ['SHA', 'HKG']]);
        $catalog = new FormDesignCatalog([], [$control]);
        $field = ['kind' => $control->kind, 'key' => 'destination', 'label' => 'Flight to', 'placeholder' => 'Choose an airport', 'required' => true];
        $schema = (new FormDesignCompiler($catalog))->compile('urn:travel:1', ['name' => 'Travel', 'rows' => [[$field]]]);
        $document = json_decode($schema->schema, true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame(['SHA', 'HKG'], $document['properties']['destination']['enum']);
        static::assertSame('Choose an airport', $document['properties']['destination']['x-shopwell-placeholder']);
        static::assertSame(['destination'], $document['required']);
        static::assertSame([['destination']], $document['x-shopwell-layout']);
        static::assertSame('travel.city', $catalog->palette()[$control->kind]['snippet']);
    }

    public function testTemplateRetainsThePublishedWidthsAndFieldOrder(): void
    {
        $text = new FormControl('text', 'text', 'regular-text', ['type' => 'string']);
        $field = ['kind' => 'text', 'label' => 'Field', 'required' => false];
        $row = [['key' => 'amount', 'width' => 1.5] + $field, ['key' => 'currency'] + $field, ['key' => 'date', 'stacked' => true] + $field];
        $form = (new FormDesignCompiler(new FormDesignCatalog([], [$text])))->compile('urn:form:1', ['name' => 'Payment', 'rows' => [$row]]);
        $schema = json_decode($form->schema, true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame([['amount', 'currency', 'date']], $schema['x-shopwell-layout']);
        static::assertSame(['amount' => 1.5], $schema['x-shopwell-column-widths']);
        $copy = (new FormDesignCatalog([$form], [$text]))->templates()[0]['rows'][0];
        static::assertSame(1.5, $copy[0]['width'] ?? null);
        static::assertArrayNotHasKey('width', $copy[1]);
        static::assertSame(['date'], $schema['x-shopwell-stacked-fields']);
        static::assertTrue($copy[2]['stacked'] ?? false);
    }

    public function testSectionRowsRoundTripThroughAPublishedTemplate(): void
    {
        $control = new FormControl('text', 'text', 'regular-text', ['type' => 'string']);
        $compiler = new FormDesignCompiler(new FormDesignCatalog([], [$control]));
        $row = [['key' => 'notes', 'kind' => 'text', 'label' => 'Notes', 'required' => false]];
        $sections = [['id' => 'info', 'title' => 'Information', 'rowCount' => 1], ['id' => 'later', 'title' => 'Later', 'rowCount' => 0]];
        $form = $compiler->compile('urn:form:1', ['name' => 'Leave', 'rows' => [$row], 'sections' => $sections]);
        static::assertSame($sections, (new FormDesignCatalog([$form], [$control]))->templates()[0]['sections'] ?? null);
        $this->expectException(FormException::class);
        $compiler->compile('urn:form:2', ['name' => 'Leave', 'rows' => [$row, $row], 'sections' => $sections]);
    }

    public function testStackCannotStartARow(): void
    {
        $text = new FormControl('text', 'text', 'regular-text', ['type' => 'string']);
        $field = ['kind' => 'text', 'key' => 'notes', 'label' => 'Notes', 'required' => false, 'stacked' => true];
        $this->expectException(FormException::class);
        (new FormDesignCompiler(new FormDesignCatalog([], [$text])))->compile('urn:form:1', ['name' => 'Payment', 'rows' => [[$field]]]);
    }

    public function testZeroWidthIsRejected(): void
    {
        $text = new FormControl('text', 'text', 'regular-text', ['type' => 'string']);
        $field = ['kind' => 'text', 'key' => 'notes', 'label' => 'Notes', 'required' => false, 'width' => 0];
        $this->expectException(FormException::class);
        (new FormDesignCompiler(new FormDesignCatalog([], [$text])))->compile('urn:form:1', ['name' => 'Payment', 'rows' => [[$field]]]);
    }

    public function testChainedFieldsUseStableKeysInAnyLayoutOrder(): void
    {
        $control = new FormControl('extension:toggle', 'toggle', 'regular-square', ['type' => 'boolean']);
        $field = ['kind' => $control->kind, 'label' => 'Toggle', 'required' => true];
        $rows = [
            [['key' => 'detail', 'visibleWhen' => ['source' => 'child', 'equals' => false]] + $field],
            [['key' => 'child', 'visibleWhen' => ['source' => 'root', 'equals' => true]] + $field],
            [['key' => 'root'] + $field],
        ];
        $compiler = new FormDesignCompiler(new FormDesignCatalog([], [$control]));
        $form = $compiler->compile('urn:form:1', ['name' => 'Toggles', 'rows' => $rows]);
        $schema = json_decode($form->schema, true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame(['root'], $schema['required']);
        static::assertSame(['child', 'detail'], array_column($schema['x-shopwell-visibility'], 'field'));
        $answers = (object) ['root' => true, 'child' => false, 'detail' => false];
        static::assertEquals($answers, FormAnswers::visible($answers, $form->schema));
        unset($answers->root);
        static::assertEquals(new \stdClass(), FormAnswers::visible($answers, $form->schema));

        $template = (new FormDesignCatalog([$form], [$control]))->templates()[0];
        static::assertSame($rows[0][0]['visibleWhen'], $template['rows'][0][0]['visibleWhen'] ?? null);
        static::assertTrue($template['rows'][0][0]['required']);
    }

    public function testCopiedChoiceConditionSurvivesRenamingAndReorderingItsOptions(): void
    {
        $choice = new ChoiceFormControl('extension:purpose', 'regular-circle', multiple: false);
        $text = new FormControl('text', 'text', 'regular-text', ['type' => 'string']);
        $purpose = ['key' => 'purpose', 'kind' => $choice->kind, 'label' => 'Purpose', 'required' => true, 'settings' => [
            'options' => [['value' => 'purchase', 'label' => 'Purchase'], ['value' => 'other', 'label' => 'Other']],
        ]];
        $notes = ['key' => 'notes', 'kind' => $text->kind, 'label' => 'Notes', 'required' => true, 'visibleWhen' => ['source' => 'purpose', 'equals' => 'other']];
        $controls = [$choice, $text];
        $original = (new FormDesignCompiler(new FormDesignCatalog([], $controls)))->compile('urn:form:1', ['name' => 'Payment', 'rows' => [[$purpose], [$notes]]]);
        $catalog = new FormDesignCatalog([$original], $controls);
        $copy = $catalog->templates()[0];
        static::assertSame('options', $catalog->controls()[$copy['rows'][0][0]['kind']]['visibilityOptionsSetting']);
        $copy['rows'][0][0]['settings']['options'] = [['value' => 'other', 'label' => 'Miscellaneous'], ['value' => 'purchase', 'label' => 'Purchase']];

        $published = (new FormDesignCompiler($catalog))->compile('urn:form:2', $copy);
        $answers = (object) ['purpose' => 'other', 'notes' => 'Travel'];
        static::assertEquals($answers, FormAnswers::visible($answers, $published->schema));
        $answers->purpose = 'purchase';
        static::assertEquals((object) ['purpose' => 'purchase'], FormAnswers::visible($answers, $published->schema));
    }

    #[DataProvider('invalidChoices')]
    public function testRequiresAnExistingSingleChoiceValue(bool $multiple, string|bool $answer): void
    {
        $choice = new ChoiceFormControl('choice', 'regular-circle', $multiple);
        $source = ['key' => 'purpose', 'kind' => 'choice', 'label' => 'Purpose', 'required' => false, 'settings' => [
            'options' => [['value' => 'other', 'label' => 'Other']],
        ]];
        $target = ['key' => 'detail', 'visibleWhen' => ['source' => 'purpose', 'equals' => $answer]] + $source;

        $this->expectException(FormException::class);
        (new FormDesignCompiler(new FormDesignCatalog([], [$choice])))->compile('urn:form:1', ['name' => 'Payment', 'rows' => [[$source], [$target]]]);
    }

    public static function invalidChoices(): \Generator
    {
        yield 'deleted value' => [false, 'purchase'];
        yield 'option label' => [false, 'Other'];
        yield 'boolean answer' => [false, false];
        yield 'multiple choice' => [true, 'other'];
    }

    #[DataProvider('invalidVisibility')]
    public function testRejectsInvalidVisibility(string $source, mixed $answer): void
    {
        $control = new FormControl('flag', 'toggle', 'regular-square', ['type' => 'boolean']);
        $field = ['kind' => 'flag', 'label' => 'Toggle', 'required' => false];
        $rows = [[
            ['key' => 'child', 'visibleWhen' => ['source' => 'root', 'equals' => true]] + $field,
            ['key' => 'root', 'visibleWhen' => ['source' => $source, 'equals' => $answer]] + $field,
        ]];
        $this->expectException(FormException::class);
        (new FormDesignCompiler(new FormDesignCatalog([], [$control])))->compile('urn:form:1', ['name' => 'Toggles', 'rows' => $rows]);
    }

    public static function invalidVisibility(): \Generator
    {
        yield 'missing field' => ['missing', true];
        yield 'cycle' => ['child', true];
        yield 'self-reference' => ['root', false];
        yield 'invalid comparison' => ['child', 'true'];
    }

    public function testUnregisteredControlsCannotEnterPublishedSchema(): void
    {
        $compiler = new FormDesignCompiler(new FormDesignCatalog([], []));
        $this->expectException(FormException::class);
        $compiler->compile('urn:report:1', ['name' => 'Report', 'rows' => [[['key' => 'date', 'kind' => 'missing:date', 'label' => 'Date', 'required' => false]]]]);
    }
}
