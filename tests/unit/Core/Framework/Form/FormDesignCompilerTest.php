<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\Form;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Form\Design\FormControl;
use Shopwell\Core\Framework\Form\Design\FormDesignCatalog;
use Shopwell\Core\Framework\Form\Design\FormDesignCompiler;
use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(FormDesignCompiler::class)]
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

    public function testUnregisteredControlsCannotEnterPublishedSchema(): void
    {
        $compiler = new FormDesignCompiler(new FormDesignCatalog([], []));
        $this->expectException(FormException::class);
        $compiler->compile('urn:report:1', ['name' => 'Report', 'rows' => [[['key' => 'date', 'kind' => 'missing:date', 'label' => 'Date', 'required' => false]]]]);
    }
}
