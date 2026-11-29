<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\Form;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Form\Design\FormControl;
use Shopwell\Core\Framework\Form\Design\FormDesignCatalog;
use Shopwell\Core\Framework\Form\Design\FormDesignCompiler;
use Shopwell\Core\Framework\Form\Design\LineItemsFormControl;
use Shopwell\Core\Framework\Form\FormException;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(LineItemsFormControl::class)]
class LineItemsFormControlTest extends TestCase
{
    public function testExtensionColumnKeepsItsConstraintsAndOrderWhenCopied(): void
    {
        $airport = new FormControl('travel:airport', 'travel.airport', 'regular-globe', ['type' => 'string', 'enum' => ['PVG', 'HKG']]);
        $items = new LineItemsFormControl([$airport]);
        $column = ['key' => 'destination', 'label' => 'Arrival airport', 'kind' => $airport->kind, 'required' => true];
        $field = ['key' => 'flights', 'label' => 'Itinerary', 'kind' => $items->kind, 'required' => true, 'settings' => ['columns' => [$column]]];
        $design = ['name' => 'Travel', 'rows' => [[$field]]];
        $published = (new FormDesignCompiler(new FormDesignCatalog([], [$items])))->compile('urn:travel:1', $design);
        $catalog = new FormDesignCatalog([$published], [$items]);
        $copy = $catalog->templates()[0];
        static::assertSame([$column], $copy['rows'][0][0]['settings']['columns'] ?? null);
        $copy['rows'][0][0]['settings']['columns'][0]['label'] = 'Destination';
        $schema = json_decode((new FormDesignCompiler($catalog))->compile('urn:travel:2', $copy)->schema, true, flags: \JSON_THROW_ON_ERROR);
        $row = $schema['properties']['flights']['items'];
        static::assertSame(['destination'], $row['x-shopwell-columns']);
        static::assertSame('Destination', $row['properties']['destination']['title']);
        static::assertSame(['PVG', 'HKG'], $row['properties']['destination']['enum']);
        static::assertSame([$airport->kind], array_column($items->getSettingsProps()['columnTypes'], 'value'));
    }

    public function testNumericExtensionColumnCanOptIntoTotals(): void
    {
        $quantity = new FormControl('stock:quantity', 'stock.quantity', 'regular-hashtag', ['type' => 'integer']);
        $control = new LineItemsFormControl([$quantity]);
        $column = ['key' => 'units', 'label' => 'Units', 'kind' => $quantity->kind, 'required' => false];
        static::assertTrue($control->getSettingsProps()['columnTypes'][0]['numeric']);
        $settings = ['columns' => [$column + ['showTotal' => true]]];
        $columns = $control->getConstraints($settings)['items']['properties'];
        static::assertInstanceOf(\stdClass::class, $columns);
        static::assertTrue($columns->units['x-shopwell-show-total']);
        $defaults = $control->getConstraints(['columns' => [$column]])['items']['properties'];
        static::assertInstanceOf(\stdClass::class, $defaults);
        static::assertArrayNotHasKey('x-shopwell-show-total', $defaults->units);
    }

    /**
     * @param list<array<string, mixed>> $columns
     */
    #[DataProvider('invalidColumns')]
    public function testInvalidColumnsCannotBePublished(array $columns): void
    {
        $control = new LineItemsFormControl([
            new FormControl('string', 'text', 'regular-text', ['type' => 'string']),
            new FormControl('decimal', 'decimal', 'regular-hashtag', ['type' => 'number']),
        ]);
        $this->expectException(FormException::class);
        $control->getConstraints(['columns' => $columns]);
    }

    public static function invalidColumns(): \Generator
    {
        $column = ['key' => 'purpose', 'kind' => 'string', 'label' => 'Purpose', 'required' => false];
        yield 'no columns' => [[]];
        yield 'duplicate keys' => [[$column, $column]];
        yield 'unregistered nested control' => [[['kind' => 'lineItems'] + $column]];
        yield 'text column total' => [[['showTotal' => true] + $column]];
        yield 'invalid toggle' => [[['showTotal' => 'false'] + $column]];
        $number = ['key' => 'price', 'kind' => 'decimal'] + $column;
        $result = ['key' => 'cost', 'productOf' => ['price', 'price']] + $number;
        yield 'multiplication with one operand' => [[$number, ['productOf' => ['price']] + $result]];
        yield 'unknown source' => [[$result]];
        yield 'text source' => [[$number, $column, ['productOf' => ['purpose', 'price']] + $result]];
        yield 'text result' => [[$number, ['kind' => 'string'] + $result]];
        yield 'self reference' => [[$number, ['productOf' => ['cost', 'price']] + $result]];
        yield 'computed source' => [[$number, $result, ['key' => 'grandTotal', 'productOf' => ['cost', 'price']] + $result]];
        yield 'missing title' => [[['label' => ''] + $column]];
    }
}
