<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Node\Parallel;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Graph\DraftGraph;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelGraphValidator;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelJoinConfiguration;
use Shopwell\Core\Framework\ApprovalFlow\Node\Parallel\ParallelSplitConfiguration;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Tests\Unit\Core\Framework\ApprovalFlow\Graph\_fixtures\GraphFixture;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(ParallelGraphValidator::class)]
class ParallelGraphValidatorTest extends TestCase
{
    public function testEachNodeVersionOwnsItsSplitAndJoinConfiguration(): void
    {
        $graph = GraphFixture::codec()->decodeWritable(new DraftGraph(GraphFixture::json()));
        $split = $graph->nodes[0];
        $join = $graph->nodes[1];
        $split->type = ParallelSplitConfiguration::TYPE;
        $split->typeVersion = '2.0.0';
        $join->type = ParallelJoinConfiguration::TYPE;
        $join->typeVersion = '2.0.0';

        $validator = new ParallelGraphValidator();
        static::assertSame([], iterator_to_array($validator->validate($graph)));

        $split->typeVersion = ParallelSplitConfiguration::VERSION;
        $split->config = (object) ['joinNodeId' => $join->id];
        $violations = iterator_to_array($validator->validate($graph));
        static::assertSame(['parallel_split_pair'], array_column($violations, 'code'));
    }
}
