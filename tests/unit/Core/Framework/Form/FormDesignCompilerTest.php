<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\Form;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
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
