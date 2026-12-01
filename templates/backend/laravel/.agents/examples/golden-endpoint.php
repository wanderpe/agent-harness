<?php

declare(strict_types=1);

/**
 * GOLDEN EXAMPLE — Laravel Endpoint (Form Request + Policy + Transaction Service + API Resource)
 * Imitate this structure: thin controller, strict FormRequest validation, explicit authorization,
 * DB::transaction() for multi-model writes, and API Resource response serialization.
 */

namespace App\Http\Controllers\Api;

use App\Actions\CreateOrderAction;
use App\Http\Controllers\Controller;
use App\Http\Requests\StoreOrderRequest;
use App\Http\Resources\OrderResource;
use App\Models\Order;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

final class OrderController extends Controller
{
    public function store(StoreOrderRequest $request, CreateOrderAction $action): JsonResponse
    {
        $this->authorize('create', Order::class);

        $order = DB::transaction(
            fn () => $action->execute($request->user(), $request->validated())
        );

        return (new OrderResource($order->loadMissing('items')))
            ->response()
            ->setStatusCode(201);
    }
}
